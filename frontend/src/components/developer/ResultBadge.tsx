import { cn } from '@/lib/utils';
import { RESULT_LABEL, type DownloadResult } from '@/lib/developer';

const STYLE: Record<DownloadResult, string> = {
  SUCCESS: 'bg-green-100 text-green-800',
  FAILED: 'bg-red-100 text-red-800',
  DENIED: 'bg-amber-100 text-amber-900',
};

export default function ResultBadge({ result }: { result: DownloadResult }) {
  return (
    <span className={cn('inline-block rounded-full px-2 py-0.5 text-xs font-medium', STYLE[result])}>
      {RESULT_LABEL[result]}
    </span>
  );
}
