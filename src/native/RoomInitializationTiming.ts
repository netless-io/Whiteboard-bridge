import type { RoomInitializationProgressEvent } from "white-web-sdk";

/** One instance per Native join. Raw Native/JS clock readings never leave the Bridge. */
export class RoomInitializationTiming {
    private offsetMs?: number;
    public constructor(private readonly nativeStartMs?: number) {}

    public event(event: RoomInitializationProgressEvent): RoomInitializationProgressEvent {
        if (!Number.isFinite(this.nativeStartMs)) return event;
        if (this.offsetMs === undefined) {
            // Both anchors use Unix milliseconds. Later wall-clock changes cannot alter elapsed time.
            const offset = event.timestamp - event.elapsedMs - this.nativeStartMs!;
            if (offset < 0) console.warn("[Bridge] initialization clock moved backwards between T0 and T1");
            this.offsetMs = Math.max(0, offset);
        }
        return { ...event, nativeElapsedMs: this.offsetMs + event.elapsedMs };
    }
}
