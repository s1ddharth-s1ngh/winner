import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import './index.css'
import AppleSyncBanner from './components/AppleSyncBanner'
const q = new URLSearchParams(location.search)
createRoot(document.getElementById('root')!).render(
  <MemoryRouter><div className="min-h-dvh bg-bg p-4 pt-28 text-ink">Winner content behind the banner<AppleSyncBanner phase={(q.get('phase') as 'syncing') ?? 'syncing'} testing={q.get('testing') === '1'} onDismiss={() => {}} /></div></MemoryRouter>,
)
