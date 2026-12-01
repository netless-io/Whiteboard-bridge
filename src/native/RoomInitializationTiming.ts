import type { RoomInitializationProgressEvent } from "white-web-sdk";

/** One instance per Native join. Raw Native/JS clock readings never leave the Bridge. */
export class RoomInitializationTiming {
    private readonly nativeStartMs?: number;
    private offsetMs?: number;

    public constructor(nativeStart: unknown) {
        const value = typeof nativeStart === "string" && /^[0-9]+$/.test(nativeStart)
            ? Number(nativeStart)
            : nativeStart;
        if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
            this.nativeStartMs = value;
        }
    }

    public event(event: RoomInitializationProgressEvent): RoomInitializationProgressEvent {
        if (this.nativeStartMs === undefined) return event;
        if (this.offsetMs === undefined) {
            // Both anchors use Unix milliseconds. Later wall-clock changes cannot alter elapsed time.
            const offset = event.timestamp - event.elapsedMs - this.nativeStartMs;
            if (offset < 0) console.warn("[Bridge] initialization clock moved backwards between T0 and T1");
            this.offsetMs = Math.max(0, offset);
        }
        return { ...event, nativeElapsedMs: this.offsetMs + event.elapsedMs };
    }
}
