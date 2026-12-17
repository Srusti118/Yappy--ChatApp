export function YappyMark({ className = 'w-9 h-9' }) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="yappyMarkGrad" x1="20" y1="15" x2="95" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8B5CF6" />
          <stop offset="55%" stopColor="#7C3AED" />
          <stop offset="100%" stopColor="#5B21B6" />
        </linearGradient>
        <linearGradient id="yappyMarkFold" x1="36" y1="70" x2="68" y2="105" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A78BFA" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#6D28D9" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d="M22 25C18.5 18.5 23.2 11 30.5 11C35.2 11 39.4 13.7 41.4 17.9L60 51.5L78.6 17.9C80.6 13.7 84.8 11 89.5 11C96.8 11 101.5 18.5 98 25L72.5 72.5V82.5C72.5 98.5 58.5 109 42.5 109C39.2 109 37.5 106.5 39.5 104.2C44.5 98.5 47.5 91.5 47.5 83.5V72.5L22 25Z"
        fill="url(#yappyMarkGrad)"
      />
      <path
        d="M47.5 72.5L72.5 72.5V82.5C72.5 95.5 62.5 105.5 49.5 108.2C45 105 47.5 93 47.5 83.5V72.5Z"
        fill="url(#yappyMarkFold)"
      />
      <path d="M44 53.5C45.2 49.5 51.8 49.5 53 53.5" stroke="#FFFFFF" strokeWidth="4.2" strokeLinecap="round" />
      <path d="M67 53.5C68.2 49.5 74.8 49.5 76 53.5" stroke="#FFFFFF" strokeWidth="4.2" strokeLinecap="round" />
      <path d="M48 61.5C52 68.5 68 68.5 72 61.5" stroke="#FFFFFF" strokeWidth="4.5" strokeLinecap="round" />
    </svg>
  )
}

export function YappyLogo({
  size = 'md',
  showTagline = false,
  className = '',
}) {
  const sizes = {
    sm: { mark: 'w-7 h-7', text: 'text-xl', tag: 'text-[10px]' },
    md: { mark: 'w-9 h-9', text: 'text-2xl', tag: 'text-xs' },
    lg: { mark: 'w-14 h-14', text: 'text-4xl', tag: 'text-sm' },
  }
  const s = sizes[size] || sizes.md

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <YappyMark className={`${s.mark} shrink-0 drop-shadow-[0_4px_12px_rgba(124,58,237,0.28)]`} />
      <div className="flex flex-col leading-none">
        <span className={`${s.text} font-extrabold tracking-tight text-[#0d0728] dark:text-white`}>
          yappy
        </span>
        {showTagline && (
          <span className={`${s.tag} font-semibold tracking-[0.14em] text-purple-600 dark:text-purple-400 mt-1`}>
            happy yapping.
          </span>
        )}
      </div>
    </div>
  )
}
