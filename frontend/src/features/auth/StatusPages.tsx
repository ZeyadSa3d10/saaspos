import { Link } from 'react-router-dom';
import { CreditCard, FileQuestion, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useT } from '@/i18n';
import { Button, EmptyState } from '@/ui';

export function ForbiddenPage() {
  const { t } = useT();
  return (
    <div style={{ minHeight: '80dvh', display: 'grid', placeItems: 'center', padding: 'var(--space-6)' }}>
      <EmptyState
        icon={<ShieldAlert size={28} />}
        title={t('sub.forbiddenTitle')}
        description={t('sub.forbiddenDesc')}
        actions={
          <Link to="/app">
            <Button>{t('common.back')}</Button>
          </Link>
        }
      />
    </div>
  );
}

export function NotFoundPage() {
  const { t } = useT();
  return (
    <div style={{ minHeight: '80dvh', display: 'grid', placeItems: 'center', padding: 'var(--space-6)' }}>
      <EmptyState
        icon={<FileQuestion size={28} />}
        title={t('sub.notFoundTitle')}
        description={t('sub.notFoundDesc')}
        actions={
          <Link to="/login">
            <Button>{t('common.back')}</Button>
          </Link>
        }
      />
    </div>
  );
}

export function SubscriptionExpiredPage() {
  const { t } = useT();
  const { logout } = useAuth();
  return (
    <div className="auth-page">
      <div className="auth-page__center">
        <div className="auth-card">
          <EmptyState
            icon={<CreditCard size={28} />}
            title={t('sub.expiredTitle')}
            description={t('sub.expiredDesc')}
            actions={
              <Button variant="secondary" onClick={() => void logout()}>
                {t('common.logout')}
              </Button>
            }
          />
        </div>
      </div>
    </div>
  );
}
