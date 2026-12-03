// Previous / Next controls shared by the admin appointment tables.
function Pagination({ page, totalPages, onPageChange }) {
  return (
    <div className="pagination">
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        className="pagination-button"
      >
        Previous
      </button>

      <span className="pagination-pages">
        Page {page} of {totalPages}
      </span>

      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
        className="pagination-button"
      >
        Next
      </button>
    </div>
  );
}

export default Pagination;
