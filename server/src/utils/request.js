/** Client details recorded alongside sessions and audit entries. */
export function getRequestMeta(req) {
  return {
    ip: req.ip ?? null,
    userAgent: req.get('user-agent')?.slice(0, 500) ?? null,
  };
}

/** The signed-in user performing an action, plus request metadata for the audit trail. */
export function actorFrom(req) {
  return { id: req.user.id, role: req.user.role, fullName: req.user.fullName, ...getRequestMeta(req) };
}

/** Pagination from validated query params, with a safe page-size ceiling. */
export function pagination(query, defaultSize = 20) {
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || defaultSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function pageMeta({ page, pageSize }, total) {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Escape LIKE wildcards in user search terms. */
export function likePattern(term) {
  return `%${String(term).replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}
