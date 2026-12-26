import { getJobManager, guardDemoModeWrite } from '../../../../../server/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  _request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  const blocked = guardDemoModeWrite();
  if (blocked) return blocked;

  const { jobId } = await context.params;
  const job = getJobManager().cancelJob(jobId);
  if (!job) {
    return Response.json({ error: '未找到任务' }, { status: 404 });
  }
  return Response.json({ job });
}
