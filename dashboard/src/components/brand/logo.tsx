type LogoProps = {
  size?: number;
  withWordmark?: boolean;
  className?: string;
};

export function Logo({ size = 22, withWordmark = false, className }: LogoProps) {
  return (
    <span
      className={className}
      style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-hidden
        style={{ display: "block" }}
      >
        <rect width="32" height="32" rx="6" fill="#37352F" />
        <path
          d="M10 9h11v3.2h-7.4v2.3h6.6v3.1h-6.6v2.2H21V23H10V9Z"
          fill="#FFFDFA"
        />
        <circle cx="24.5" cy="22.5" r="2.5" fill="#EA4E43" />
      </svg>
      {withWordmark && (
        <span
          style={{
            fontFamily: "var(--font-display)",
            fontSize: 17,
            fontWeight: 500,
            color: "var(--color-fg)",
            letterSpacing: "-0.01em",
          }}
        >
          emberflow
        </span>
      )}
    </span>
  );
}
