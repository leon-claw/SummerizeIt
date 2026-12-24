import { LibraryShell } from '../components/LibraryShell';
import { getLibraryStore } from '../server/runtime';

export const dynamic = 'force-dynamic';

export default async function HomePage(props: {
  searchParams: Promise<{ import?: string }>;
}) {
  const searchParams = await props.searchParams;
  const store = getLibraryStore();
  const initialVideos = store.listVideos();
  const initialConfig = store.getPublicLlmConfig();

  return (
    <LibraryShell
      initialVideos={initialVideos}
      initialConfig={initialConfig}
      focusImportOnMount={searchParams.import === '1'}
    />
  );
}
