import { Link } from 'react-router';
import { buttonClasses, EmptyState } from '@/ui';
import { useDocumentTitle } from '../shell/Page';

export default function NotFound() {
  useDocumentTitle('Not found');
  return (
    <main className="flex min-h-dvh items-center justify-center">
      <EmptyState
        title="There is nothing at this address"
        action={
          <Link to="/learn" className={buttonClasses()}>
            Back to learning
          </Link>
        }
      >
        The link may be old. Your progress is untouched.
      </EmptyState>
    </main>
  );
}
