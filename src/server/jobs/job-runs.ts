import "server-only";
import { eq } from "drizzle-orm";
import { jobRuns } from "@/db/schema";
import type { Database } from "@/server/db";

/**
 * Records a background job run for the platform health page. The summary must
 * hold counts only. The job's own result and error are passed through.
 */
export async function recordJobRun<T extends Record<string, number | string>>(
  dbx: Database,
  job: string,
  fn: () => Promise<T>,
): Promise<T> {
  const [run] = await dbx.insert(jobRuns).values({ job }).returning({ id: jobRuns.id });
  try {
    const summary = await fn();
    const failed = typeof summary.failed === "number" && summary.failed > 0;
    await dbx
      .update(jobRuns)
      .set({ status: failed ? "failed" : "succeeded", finishedAt: new Date(), summary })
      .where(eq(jobRuns.id, run!.id));
    return summary;
  } catch (err) {
    await dbx
      .update(jobRuns)
      .set({ status: "failed", finishedAt: new Date(), error: (err instanceof Error ? err.message : String(err)).slice(0, 500) })
      .where(eq(jobRuns.id, run!.id));
    throw err;
  }
}
