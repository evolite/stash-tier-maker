import { SortIcon } from '@shared/SortIcon';
import { createElement, api } from '@shared/stash';

export const icon = (name: string, className?: string) => {
  const fa = api.libraries.FontAwesomeSolid?.['fa' + name];
  return fa ? (
    <api.libraries.ReactFontAwesome.FontAwesomeIcon icon={fa} className={className} aria-hidden />
  ) : null;
};
// The class says what a button is for; Stash's variant gives it its look.
const variants: Record<string, string> = {
  'tm-primary': 'primary',
  'tm-new': 'primary',
  'tm-review': 'outline-primary',
  'tm-danger': 'danger',
  'tm-write': 'danger',
};

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  title: string;
  glyph?: string;
  compact?: boolean | 'adaptive';
};

export function ActionButton({
  title,
  onClick,
  glyph,
  className = '',
  disabled = false,
  compact = false,
  ...extra
}: ButtonProps) {
  const { Button } = api.libraries.Bootstrap;
  return (
    <Button
      type="button"
      size="sm"
      variant={compact === true ? 'minimal' : (variants[className] ?? 'secondary')}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className={
        'tm-btn ' +
        className +
        (compact === true ? ' tm-icon' + (className === 'tm-danger' ? ' text-danger' : '') : '')
      }
      {...(extra as object)}
    >
      {glyph && icon(glyph)}
      {compact === 'adaptive' ? <span className="tm-btn-label">{title}</span> : !compact && title}
    </Button>
  );
}

export function SortDirection({
  descending,
  reverse,
  disabled,
}: {
  descending: boolean;
  reverse: () => void;
  disabled: boolean;
}) {
  const title = descending ? 'Sort ascending' : 'Sort descending';
  const { Button } = api.libraries.Bootstrap;
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      title={title}
      aria-label={title}
      className="tm-btn tm-direction"
      disabled={disabled}
      onClick={reverse}
    >
      <SortIcon descending={descending} />
    </Button>
  );
}
