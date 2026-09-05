import { z } from "zod";

export const DraftSegmentSchema = z.object({
  id: z.string(),
  draft_id: z.string(),
  beat_id: z.string(),
  sequence: z.number().int(),
  prose: z.string(),
  source_run_id: z.string().nullable(),
  parent_segment_id: z.string().nullable(),
  created_at: z.string(),
});
export type DraftSegment = z.infer<typeof DraftSegmentSchema>;

export function assembleSegmentProse(segments: DraftSegment[]): string {
  return [...segments]
    .sort((a, b) => a.sequence - b.sequence)
    .map((segment) => segment.prose)
    .join("\n\n");
}
