import { useState } from "react";

// Split a list into pages of `perPage` items. When rows are removed or the
// list is filtered, the table stays on the last page that still exists
// instead of showing an empty page such as "Page 3 of 1".
export default function usePagination(items, perPage = 5) {
  const [requestedPage, setPage] = useState(1);

  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  const page = Math.min(requestedPage, totalPages);
  const pageItems = items.slice((page - 1) * perPage, page * perPage);

  return { page, totalPages, pageItems, setPage };
}
