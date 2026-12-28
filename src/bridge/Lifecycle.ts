/** Single document owner. It does not cancel SDK transports or infer socket closure. */
export type Scope = { documentId: string; generation: number };
export type State = "idle" | "joining" | "active" | "closing" | "blocked";
type ObjectHandle = { phase?: string; disconnect?: () => Promise<void>; stop?: () => void; bindHtmlElement?: (element: null) => void; logger?: { error(message: string): void } };
export type Task = {
    scope: Scope; kind: "room" | "player"; object?: ObjectHandle;
    cancelled: boolean; completed: boolean; settled: Promise<void>; settle: () => void;
    reply: (value: any) => void; disposers: Array<() => void | Promise<void>>;
    initializations: Promise<void>[];
    close?: Promise<void>; closeResult?: Promise<void>; unstable: boolean;
    closingActiveRoom?: boolean;
    abandoned?: boolean; transportCleanupStarted?: boolean; closeFailureReported?: boolean;
    closeDeadlineReported?: boolean;
    disconnecting?: boolean;
    connectionChangedOnLeave?: boolean;
    connectionWaiter?: (phase: string) => void;
    /** Explicitly false only while preparing dependencies before calling the SDK. */
    transportStarted?: boolean;
    timer?: ReturnType<typeof setTimeout>;
};
export const documentId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
export function sameScope(a?: Scope, b?: Scope): boolean {
    return !!a && !!b && a.documentId === b.documentId && a.generation === b.generation;
}
export function failure(code: string, message = code): string {
    return JSON.stringify({ __error: { code, message } });
}
class RetryableLeaveError extends Error {
    readonly name = "LeaveRetryable";
}
export function leaveFailure(error: Error): string {
    return failure(error.name === "LeaveRetryable" ? error.name : error.message, error.message);
}
let executingScope: Scope | undefined;
export function currentScope(): Scope | undefined { return executingScope; }
export function inScope<T>(scope: Scope | undefined, fn: () => T): T {
    const previous = executingScope; executingScope = scope;
    try { return fn(); } finally { executingScope = previous; }
}
export class Lifecycle {
    state: State = "idle";
    task?: Task;
    private boundary = 0;
    onState: (scope: Scope, state: State) => void = () => {};
    onLeaveFailure: (scope: Scope, message: string, code: string) => void = () => {};
    private setState(task: Task, state: State): void {
        if (this.task === task && (!task.abandoned || state === "idle")) { this.state = state; this.onState(task.scope, state); }
    }
    private reportLeaveFailure(task: Task, error: Error, pending = false): void {
        const message = `[Bridge] Previous room leave failed: ${error.message || error}`;
        const code = error.name === "LeaveRetryable" ? error.name : error.message === "LeaveTimeout" ? "LeaveTimeout" : "LeaveFailed";
        if (task.closeFailureReported || (task.closeDeadlineReported && code === "LeaveTimeout")) return;
        if (pending) task.closeDeadlineReported = true;
        else task.closeFailureReported = true;
        try { task.object?.logger?.error(message); } catch { /* Logging must not block replacement. */ }
        try { this.onLeaveFailure(task.scope, message, code); } catch { /* Native logging is also best effort. */ }
    }
    private cleanupAbandoned(task: Task): void {
        if (task.object && !task.transportCleanupStarted) {
            task.transportCleanupStarted = true;
            try {
                const cleanup = task.kind === "room" ? task.object.disconnect?.() : task.object.stop?.();
                Promise.resolve(cleanup).catch(error => this.reportLeaveFailure(task, error));
            } catch (error) { this.reportLeaveFailure(task, error); }
        }
        // Pop before invoking: a pending normal close must not dispose the same resource twice.
        while (task.disposers.length) {
            try { Promise.resolve(task.disposers.pop()!()).catch(error => this.reportLeaveFailure(task, error)); }
            catch (error) { this.reportLeaveFailure(task, error); }
        }
    }
    /** An unconfirmed failed setup can be retired. An active or draining Room remains owned. */
    continueAfterLeaveFailure(scope: Scope | undefined, message: string): void {
        const task = this.task;
        if (!task || !sameScope(scope, task.scope)) return;
        if (task.kind === "room" && (this.state === "active" ||
            (this.state === "closing" && task.closingActiveRoom))) return;
        this.reportLeaveFailure(task, new Error(message));
        task.abandoned = true; task.cancelled = true; clearTimeout(task.timer);
        this.complete(task, failure("Cancelled"));
        task.connectionWaiter?.("error");
        this.cleanupAbandoned(task);
        this.setState(task, "idle");
    }
    accepts(scope?: Scope, closing = false): boolean {
        return sameScope(scope, this.task?.scope) && (this.state === "joining" || this.state === "active" || closing);
    }
    begin(kind: Task["kind"], scope: Scope | undefined, reply: Task["reply"], timeout?: number): Task {
        if (!scope || scope.documentId !== documentId || !Number.isSafeInteger(scope.generation) || scope.generation <= this.boundary) throw new Error("StaleScope");
        if (this.state !== "idle") throw new Error(this.state === "active" ? "AlreadyJoined" : "Busy");
        this.boundary = scope.generation;
        let settle!: () => void;
        const settled = new Promise<void>(resolve => { settle = resolve; });
        const task: Task = { scope, kind, reply, settled, settle, cancelled: false, completed: false, disposers: [], initializations: [], unstable: false };
        this.task = task; this.setState(task, "joining");
        if (timeout !== undefined) task.timer = setTimeout(() => {
            if (task.completed) return;
            this.setState(task, "closing"); task.cancelled = true;
            this.complete(task, failure("JoinTimeout"));
            this.leave(task.scope).catch(() => {});
        }, timeout);
        return task;
    }
    complete(task: Task, value: any): void {
        if (task.completed) return;
        task.completed = true; clearTimeout(task.timer);
        task.reply(value);
    }
    activate(task: Task, value: any): void {
        if (task.cancelled) return;
        this.setState(task, "active"); this.complete(task, value);
    }
    phase(task: Task, phase: string): void {
        if (phase === "error" || phase === "kicked") task.unstable = true;
        if (phase === "reconnecting" && task.disconnecting) task.connectionChangedOnLeave = true;
        task.connectionWaiter?.(phase);
        if ((phase === "disconnected" || phase === "stopped" || phase === "error" || phase === "kicked") && !task.close && this.state === "active") this.setState(task, "blocked");
    }
    private async disconnectRoom(task: Task): Promise<void> {
        const room = task.object!;
        // Akko's reconnect cancellation can finish before the pending transport
        // closes. Let its normal recovery finish, then use the confirmed normal
        // disconnect path before admitting a replacement Room.
        if (room.phase === "reconnecting") {
            await new Promise<void>((resolve, reject) => {
                const finish = (error?: Error): void => {
                    clearTimeout(timer); task.connectionWaiter = undefined;
                    if (error) reject(error); else resolve();
                };
                const timer = setTimeout(() => finish(new Error("LeaveTimeout")), 20000);
                task.connectionWaiter = phase => {
                    if (phase === "connected") finish();
                    else if (phase === "disconnected" || phase === "error" || phase === "kicked") finish(new Error("CloseUnconfirmed"));
                };
            });
        }
        // A Web caller may already be draining the same Room when Native
        // leave arrives. An idempotent disconnect returns that existing work;
        // await it before cleanup instead of tearing down its pending queue.
        // SDKs that reject reentry still fail closed through this await.
        if (room.phase !== "connected" && room.phase !== "disconnecting") throw new Error("CloseUnconfirmed");
        if (task.abandoned && task.transportCleanupStarted) return;
        task.transportCleanupStarted = true;
        task.disconnecting = true;
        try { await room.disconnect!(); }
        finally { task.disconnecting = false; }
        if ((room.phase as string | undefined) !== "disconnected") throw new Error("CloseUnconfirmed");
    }
    async finish(task: Task, error?: Error): Promise<void> {
        task.settle();
        if (task.abandoned) { this.cleanupAbandoned(task); return; }
        // Once leave owns the outcome, a late preparation rejection must not
        // move an already closed task (or its replacement) back to closing.
        if (!error || task.close) return;
        this.setState(task, task.object || task.transportStarted === false ? "closing" : "blocked");
        this.complete(task, failure(error.message || "CreateFailed"));
        if (task.object || task.transportStarted === false) this.leave(task.scope).catch(() => {});
    }
    leave(scope?: Scope): Promise<void> {
        if (!scope || scope.documentId !== documentId) return Promise.reject(new Error("StaleScope"));
        const task = this.task;
        if (!task || !sameScope(scope, task.scope)) {
            // A cancel can overtake its queued create. Only lifecycle generations advance this boundary.
            if (this.state === "idle" && scope.generation >= this.boundary) {
                this.boundary = scope.generation; return Promise.resolve();
            }
            return Promise.reject(new Error("StaleScope"));
        }
        if (task.closeResult) return task.closeResult;
        const wasActive = this.state === "active";
        task.closingActiveRoom = wasActive && task.kind === "room";
        task.connectionChangedOnLeave = false;
        let keepRoomForRetry = false;
        if (wasActive) {
            task.closeFailureReported = false;
            task.closeDeadlineReported = false;
        }
        task.cancelled = true; this.setState(task, "closing");
        this.complete(task, failure("Cancelled"));
        // Defer execution until close is stored, so synchronous phase callbacks see the same close work.
        task.close = Promise.resolve().then(async () => {
            let firstError: Error | undefined;
            // No SDK transport was admitted. Cancelled continuations must check
            // task.cancelled before admitting one; dependency prefetch may finish
            // independently without holding this Room lifecycle slot.
            if (!task.object && task.transportStarted === false) {
                this.setState(task, "idle");
                return;
            }
            // Once a Room is acquired, a stalled UI/plugin mount must not keep
            // its transport alive until that initialization eventually settles.
            // The lifecycle slot still waits for all initialization and cleanup.
            const acquiredRoom = task.kind === "room" ? task.object : undefined;
            if (acquiredRoom) {
                try { await this.disconnectRoom(task); }
                catch (error) {
                    const canRetry = acquiredRoom.phase === "connected" || acquiredRoom.phase === "reconnecting";
                    if (wasActive && !task.abandoned && !task.unstable && canRetry) {
                        keepRoomForRetry = true;
                        throw error;
                    }
                    firstError = error;
                }
            }
            await task.settled;
            if (!task.object) {
                if (task.transportStarted !== false) throw new Error("CloseUnconfirmed");
                this.setState(task, "idle");
                return;
            }
            for (const initialization of task.initializations) {
                try { await initialization; } catch (error) { firstError = firstError || error; }
            }
            try {
                if (task.kind === "room") {
                    if (!acquiredRoom) await this.disconnectRoom(task);
                }
                else if (!task.abandoned || !task.transportCleanupStarted) { task.transportCleanupStarted = true; task.object.stop!(); }
            } catch (error) { firstError = error; }
            while (task.disposers.length) {
                try { await task.disposers.pop()!(); } catch (error) { firstError = firstError || error; }
            }
            if (firstError) throw firstError;
            // A late acquired Room may be closed normally after a cancelled create.
            if (task.unstable || task.connectionChangedOnLeave) throw new Error("CloseUnconfirmed");
            this.setState(task, "idle");
        }).catch(error => {
            if (keepRoomForRetry && !task.abandoned) {
                const retryable = new RetryableLeaveError(error.message || String(error));
                this.reportLeaveFailure(task, retryable);
                task.cancelled = false;
                task.transportCleanupStarted = false;
                task.close = undefined;
                task.closeResult = undefined;
                this.setState(task, "active");
                throw retryable;
            }
            this.reportLeaveFailure(task, error);
            this.setState(task, "blocked");
            throw error;
        });
        task.closeResult = new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => {
                const error = new Error("LeaveTimeout");
                const phase = task.object?.phase;
                if (wasActive && !task.abandoned && !task.unstable &&
                    (phase === "connected" || phase === "reconnecting" || phase === "disconnecting")) {
                    // The reconnect waiter can conclusively fail before a
                    // disconnect is sent. If the SDK is already disconnecting,
                    // only its result can settle the Room's actual state.
                    if (task.connectionWaiter) return;
                    if (task.disconnecting) {
                        this.reportLeaveFailure(task, error, true);
                        return;
                    }
                }
                this.reportLeaveFailure(task, error);
                this.setState(task, "blocked");
                reject(error);
            }, 20000);
            task.close!.then(() => { clearTimeout(timer); resolve(); }, error => { clearTimeout(timer); reject(error); });
        });
        return task.closeResult;
    }
}
export const lifecycle = new Lifecycle();
