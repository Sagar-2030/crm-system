import { Children, cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';

export function Button({ variant = 'secondary', className = '', type = 'button', children, ...props }) {
  return <button type={type} className={`btn ${variant}${className ? ` ${className}` : ''}`} {...props}>{children}</button>;
}

export function IconButton({ label, className = '', children, ...props }) {
  return <button type="button" className={`icon-btn${className ? ` ${className}` : ''}`} aria-label={label} title={label} {...props}>{children}</button>;
}

export function Input({ className = '', ...props }) {
  return <input className={`ui-input${className ? ` ${className}` : ''}`} {...props} />;
}

export function Select({ className = '', children, ...props }) {
  return <select className={`ui-select${className ? ` ${className}` : ''}`} {...props}>{children}</select>;
}

export function Textarea({ className = '', ...props }) {
  return <textarea className={`ui-textarea${className ? ` ${className}` : ''}`} {...props} />;
}

export function Avatar({ name = '', size = 'medium', className = '', ...props }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'U';
  return <span className={`avatar avatar-${size}${className ? ` ${className}` : ''}`} aria-label={name || 'User'} {...props}>{initials}</span>;
}

export function StatusBadge({ children, status, className = '' }) {
  const value = status || children || 'Status';
  const token = String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return <span className={`badge status-badge status-${token}${className ? ` ${className}` : ''}`}>{value}</span>;
}

export const StageBadge = ({ stage }) => <StatusBadge className={`stage-${stage}`} status={stage} />;

export function Field({ label, children, hint, error, required = false, className = '' }) {
  const generatedId = useId();
  const child = Children.count(children) === 1 ? Children.only(children) : null;
  const isRequired = required || Boolean(isValidElement(child) && child.props.required);
  const labelHasRequiredMark = typeof label === 'string' && label.trim().endsWith('*');
  const controlId = (isValidElement(child) && child.props.id) || generatedId;
  const hintId = hint ? `${generatedId}-hint` : undefined;
  const errorId = error ? `${generatedId}-error` : undefined;
  const describedBy = [isValidElement(child) && child.props['aria-describedby'], hintId, errorId].filter(Boolean).join(' ') || undefined;
  const control = isValidElement(child)
    ? cloneElement(child, {
        id: controlId,
        required: required || child.props.required,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : child.props['aria-invalid'],
      })
    : children;

  return (
    <div className={`field${className ? ` ${className}` : ''}`}>
      <label htmlFor={controlId}><span>{label}{isRequired && !labelHasRequiredMark && <span className="required-indicator" aria-hidden="true"> *</span>}</span></label>
      {control}
      {hint && <small className="field-hint" id={hintId}>{hint}</small>}
      {error && <small className="field-error" id={errorId}>{error}</small>}
    </div>
  );
}

export const Alert = ({ children, kind = 'error', role }) => (
  children ? <div className={`alert ${kind}`} role={role || (kind === 'error' ? 'alert' : 'status')}>{children}</div> : null
);

export function EmptyState({ title, children, icon, action, className = '' }) {
  return (
    <div className={`empty-state${className ? ` ${className}` : ''}`}>
      {icon && <span className="empty-state-icon" aria-hidden="true">{icon}</span>}
      {title && <strong>{title}</strong>}
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export const Empty = ({ children = 'Nothing to show yet.' }) => <EmptyState>{children}</EmptyState>;

export function Skeleton({ width, height = 16, className = '', rounded = false }) {
  return <span className={`skeleton${rounded ? ' skeleton-rounded' : ''}${className ? ` ${className}` : ''}`} style={{ width, height }} aria-hidden="true" />;
}

export function FilterBar({ children, className = '', ...props }) {
  return <div className={`filter-bar${className ? ` ${className}` : ''}`} {...props}>{children}</div>;
}

export function Tabs({ value, onChange, items, label = 'View options', className = '' }) {
  return (
    <div className={`ui-tabs${className ? ` ${className}` : ''}`} role="group" aria-label={label}>
      {items.map((item) => (
        <button key={item.value} type="button" className="ui-tab" aria-pressed={value === item.value} onClick={() => onChange(item.value)}>
          {item.icon}{item.label}
        </button>
      ))}
    </div>
  );
}

export function Tooltip({ label, children, className = '' }) {
  return <span className={`ui-tooltip${className ? ` ${className}` : ''}`} data-tooltip={label}>{children}</span>;
}

export function DropdownMenu({ label, trigger, children, align = 'end' }) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef(null);
  const triggerRef = useRef(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!wrapperRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={wrapperRef} className={`ui-dropdown ui-dropdown-${align}`}>
      <button ref={triggerRef} type="button" aria-haspopup="true" aria-expanded={open} aria-controls={menuId} aria-label={label} onClick={() => setOpen((value) => !value)}>
        {trigger || <>{label}<ChevronDown size={15} /></>}
      </button>
      {open && <div className="ui-dropdown-menu" id={menuId} aria-label={label}>{children}</div>}
    </div>
  );
}

export function Modal({ title, onClose, children, size = 'medium', labelledBy }) {
  const titleId = useId();
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const dialog = dialogRef.current;
    const focusable = () => Array.from(dialog?.querySelectorAll(
      'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
    ) || []).filter((element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true' && element.getClientRects().length > 0);
    const first = focusable()[0];
    (first || dialog)?.focus();

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) {
        event.preventDefault();
        dialog?.focus();
        return;
      }
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (!dialog?.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? lastItem : firstItem).focus();
      } else if (event.shiftKey && (document.activeElement === firstItem || document.activeElement === dialog)) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);

  const onBackdropMouseDown = (event) => {
    if (event.target === event.currentTarget) onClose?.();
  };

  return (
    <div className="modal-backdrop" onMouseDown={onBackdropMouseDown}>
      <div ref={dialogRef} className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy || titleId} tabIndex={-1}>
        <div className="modal-head">
          <h3 id={titleId}>{title}</h3>
          <IconButton label="Close dialog" onClick={onClose}><X size={18} /></IconButton>
        </div>
        {children}
      </div>
    </div>
  );
}

function cellValue(row, column) {
  if (column.value) return column.value(row);
  return column.key ? row?.[column.key] : '';
}

export function DataTable({
  columns = [], rows = [], rowKey = '_id', label = 'Records', searchable = false, searchKeys,
  filters, toolbar, loading = false, emptyTitle = 'No records found', emptyMessage = 'Try changing your search or filters.',
  selectable = false, selectedKeys, onSelectionChange, pageSize = 10, className = '',
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState({ key: '', direction: 'asc' });
  const [page, setPage] = useState(1);
  const [internalSelection, setInternalSelection] = useState([]);
  const selected = selectedKeys || internalSelection;

  const filteredRows = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return rows;
    return rows.filter((row) => {
      const values = searchKeys ? searchKeys.map((key) => row?.[key]) : Object.values(row || {});
      return values.some((value) => (typeof value === 'string' || typeof value === 'number') && String(value).toLocaleLowerCase().includes(term));
    });
  }, [query, rows, searchKeys]);
  const sortedRows = useMemo(() => {
    if (!sort.key) return filteredRows;
    const column = columns.find((item) => item.key === sort.key);
    return [...filteredRows].sort((left, right) => {
      const a = cellValue(left, column);
      const b = cellValue(right, column);
      const result = typeof a === 'number' && typeof b === 'number'
        ? a - b
        : String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });
      return sort.direction === 'asc' ? result : -result;
    });
  }, [columns, filteredRows, sort]);
  const pages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const pageRows = sortedRows.slice((page - 1) * pageSize, page * pageSize);
  const keysOnPage = pageRows.map((row, index) => typeof rowKey === 'function' ? rowKey(row) : row?.[rowKey] ?? index);
  const allSelected = keysOnPage.length > 0 && keysOnPage.every((key) => selected.includes(key));
  const updateSelection = (next) => {
    if (!selectedKeys) setInternalSelection(next);
    onSelectionChange?.(next);
  };

  const toggleSort = (key) => {
    setPage(1);
    setSort((current) => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' }));
  };
  const toggleAll = () => {
    const next = allSelected ? selected.filter((key) => !keysOnPage.includes(key)) : Array.from(new Set([...selected, ...keysOnPage]));
    updateSelection(next);
  };

  return (
    <section className={`data-table${className ? ` ${className}` : ''}`} aria-label={label} aria-busy={loading}>
      {(searchable || filters || toolbar) && <div className="data-table-toolbar">
        {searchable && <label className="data-table-search"><span className="sr-only">Search {label.toLowerCase()}</span><input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search records" /></label>}
        {filters}
        {toolbar && <div className="data-table-toolbar-actions">{toolbar}</div>}
      </div>}
      <div className="table-wrap" role="region" aria-label={`${label} table`} tabIndex={0}>
        <table>
          <thead><tr>
            {selectable && <th scope="col" className="data-table-select"><input type="checkbox" aria-label={`Select all ${label.toLowerCase()} on this page`} checked={allSelected} onChange={toggleAll} /></th>}
            {columns.map((column) => <th key={column.key || column.label} scope="col" className={column.headerClassName}>
              {column.sortable === false ? column.label : <button type="button" className="data-table-sort" aria-label={`Sort by ${column.label}`} aria-sort={sort.key === column.key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'} onClick={() => toggleSort(column.key)}>{column.label}{sort.key === column.key && <span aria-hidden="true">{sort.direction === 'asc' ? ' ↑' : ' ↓'}</span>}</button>}
            </th>)}
          </tr></thead>
          <tbody>
            {loading ? Array.from({ length: Math.min(pageSize, 6) }, (_, index) => <tr key={`skeleton-${index}`}><td colSpan={columns.length + (selectable ? 1 : 0)}><Skeleton width="72%" /></td></tr>) : pageRows.length ? pageRows.map((row, index) => {
              const key = typeof rowKey === 'function' ? rowKey(row) : row?.[rowKey] ?? index;
              return <tr key={key}>
                {selectable && <td className="data-table-select"><input type="checkbox" aria-label={`Select row ${index + 1}`} checked={selected.includes(key)} onChange={() => updateSelection(selected.includes(key) ? selected.filter((item) => item !== key) : [...selected, key])} /></td>}
                {columns.map((column) => <td key={column.key || column.label} className={column.className}>{column.render ? column.render(row) : cellValue(row, column)}</td>)}
              </tr>;
            }) : <tr><td colSpan={columns.length + (selectable ? 1 : 0)}><EmptyState title={emptyTitle}>{emptyMessage}</EmptyState></td></tr>}
          </tbody>
        </table>
      </div>
      {!loading && pages > 1 && <div className="data-table-pager"><span>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, sortedRows.length)} of {sortedRows.length}</span><div><Button onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1}><ChevronLeft size={15} />Previous</Button><Button onClick={() => setPage((value) => Math.min(pages, value + 1))} disabled={page >= pages}>Next<ChevronRight size={15} /></Button></div></div>}
    </section>
  );
}

export function Pager({ page, pages, onChange }) {
  if (!pages || pages <= 1) return null;
  return (
    <nav className="pager" aria-label="Pagination">
      <Button disabled={page <= 1} onClick={() => onChange(page - 1)}><ChevronLeft size={15} />Previous</Button>
      <span aria-live="polite">Page {page} of {pages}</span>
      <Button disabled={page >= pages} onClick={() => onChange(page + 1)}>Next<ChevronRight size={15} /></Button>
    </nav>
  );
}
