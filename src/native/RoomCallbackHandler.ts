import {logger} from '../utils/Logger'
import { scopedCall } from '../bridge';
import {createPageState} from '../utils/Funs'
import {ActionFrameResult, ActionQueueError, IllusionQueuePressure, RoomState} from "white-web-sdk";
import {NativeDisplayerState} from '../bridge/Displayer';

import { lifecycle, Task } from "../bridge/Lifecycle";

type NativeRoomState = RoomState & NativeDisplayerState;
type NoteDrainError = {
    reason: "set-readonly" | "disconnect";
    kind: "timeout" | "failure";
    stage: "appliance" | "sdk";
    failureReasons: readonly string[];
};
type ViewStorageDeleteError = {
    viewId: string;
    stage: "collector" | "sdk";
    reason: string;
    delivery?: "not-sent" | "unknown";
};

export class RoomCallbackHandler {
    private call: ReturnType<typeof scopedCall>;
    constructor(private task?: Task, enableActionFrameResult = false) {
        this.call = scopedCall(task?.scope);
        if (enableActionFrameResult) {
            this.onActionFrameResult = event => this.emitQueueEvent("room.fireActionFrameResult", event, true);
        }
    }

    onIllusionQueuePressure = (event: IllusionQueuePressure) => {
        this.emitQueueEvent("room.fireIllusionQueuePressure", event, event.status !== "warning");
    };

    onActionQueueError = (event: ActionQueueError) => {
        this.emitQueueEvent("room.fireActionQueueError", event, true);
    };

    onActionFrameResult?: (event: ActionFrameResult) => void;

    onNoteDrainError = (event: NoteDrainError): void => {
        this.emitQueueEvent("room.fireNoteDrainError", event, true);
    };

    onViewStorageDeleteError = (event: ViewStorageDeleteError): void => {
        this.emitQueueEvent("room.fireViewStorageDeleteError", event, true);
    };

    private emitQueueEvent(method: string, event: IllusionQueuePressure | ActionQueueError | ActionFrameResult | NoteDrainError | ViewStorageDeleteError, allowClosing: boolean): void {
        const task = this.task;
        if (!task || task.abandoned || lifecycle.task !== task) return;
        const finalizing = lifecycle.state === "closing" || lifecycle.state === "blocked";
        // Transport failures and session settlement can arrive after the disconnect callback.
        if (finalizing ? allowClosing : !task.cancelled && lifecycle.accepts(task.scope)) {
            this.call(method, JSON.stringify(event));
        }
    }
    // RoomCallbacks
    onPhaseChanged = (phase) => {
        if (this.task) lifecycle.phase(this.task, phase);
        this.call("room.firePhaseChanged", phase);


    }

    onCanUndoStepsUpdate = (canUndoSteps: number) => {
        this.call("room.fireCanUndoStepsUpdate", canUndoSteps);
    }

    onCanRedoStepsUpdate = (canRedoSteps: number)  => {
        this.call("room.fireCanRedoStepsUpdate", canRedoSteps);
    }
    
    onRoomStateChanged = (modifyState: Partial<NativeRoomState>) => {

        const {sceneState, ...resetState} = modifyState;

        if (window.manager) {
            // sceneState 由 windowManager 触发
            if (Object.keys(resetState).length !== 0) {
                this.call("room.fireRoomStateChanged", JSON.stringify(resetState));
            }
        } else {
            // 单窗口模式下，如果有 sceneState，则手动生成一个 pageState
            if (sceneState) {
                modifyState = {...modifyState, ...createPageState(sceneState)}
            }
            this.call("room.fireRoomStateChanged", JSON.stringify(modifyState));
        }
    }

    onDisconnectWithError = (error) => {
        if (this.task) lifecycle.phase(this.task, "error");
        this.call("room.fireDisconnectWithError", error.message);
    }

    onKickedWithReason = (reason: string)  => {
        if (this.task) lifecycle.phase(this.task, "kicked");
        this.call("room.fireKickedWithReason", reason);
    }

    // DisplayerCallbacks
    onCatchErrorWhenAppendFrame = (userId: number, error: Error) => {
        logger("onCatchErrorWhenAppendFrame", [userId, error.message]);
        // TODO: 在初始化 room 过程中，就回调该方法的话，对于 room 的判断会存在问题
        this.call("room.fireCatchErrorWhenAppendFrame", {userId: userId, error: error.message});
    }

    onCatchErrorWhenRender = (err: Error) => {
        // FIXME: native 端未添加
        // call("room.onCatchErrorWhenRender", {error: err.message});
    }
}
