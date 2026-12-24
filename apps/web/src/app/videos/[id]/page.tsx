import { ArrowLeft, BookMarked } from 'lucide-react';
import Link from 'next/link';
import { ReaderShell } from '../../../components/ReaderShell';
import { getLibraryStore } from '../../../server/runtime';

export const dynamic = 'force-dynamic';

export default async function VideoReaderPage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  const { id } = await props.params;
  const searchParams = await props.searchParams;
  const store = getLibraryStore();
  const video = store.getVideo(id);
  const config = store.getPublicLlmConfig();

  if (!video) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF8F4] px-6 text-center text-[#1F1D1A]">
        <BookMarked className="h-7 w-7 text-[#C5BCA9]" strokeWidth={1.5} />
        <h1 className="font-editorial mt-3 text-[20px] font-medium">
          未找到该视频记录
        </h1>
        <Link
          href="/"
          className="mt-5 inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-[#FFFFFF] px-3.5 py-2 text-[13px] font-medium text-[#1F1D1A] transition-colors hover:border-[#A65D37] hover:text-[#A65D37]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回视频库</span>
        </Link>
      </div>
    );
  }

  const querySec = Number(searchParams.t);
  const initialSeekSec =
    Number.isFinite(querySec) && querySec >= 0
      ? querySec
      : video.lastPositionSec;

  return (
    <ReaderShell
      initialVideo={video}
      initialConfig={config}
      initialSeekSec={initialSeekSec}
    />
  );
}
