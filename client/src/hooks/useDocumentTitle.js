import { useEffect } from 'react';

const APP_NAME = 'DSU Help Desk';

export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : `${APP_NAME} — Dhanalakshmi Srinivasan University`;
  }, [title]);
}
