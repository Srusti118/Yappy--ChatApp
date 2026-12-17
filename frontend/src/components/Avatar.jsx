export function Avatar({
  src,
  name = 'U',
  size = 'md',
  isOnline = false,
  isGroup = false,
  className = '',
}) {
  const sizeClasses = {
    xs: 'w-7 h-7 text-xs',
    sm: 'w-9 h-9 text-sm',
    md: 'w-11 h-11 text-base',
    lg: 'w-14 h-14 text-xl',
    xl: 'w-20 h-20 text-2xl',
  }

  const dotSizes = {
    xs: 'w-2 h-2 border',
    sm: 'w-2.5 h-2.5 border-2',
    md: 'w-3 h-3 border-2',
    lg: 'w-3.5 h-3.5 border-2',
    xl: 'w-4 h-4 border-2',
  }

  const initial = (name || 'U').trim().charAt(0).toUpperCase()

  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      {src ? (
        <img
          src={src}
          alt={name}
          className={`${sizeClasses[size] || sizeClasses.md} rounded-full object-cover bg-purple-100 dark:bg-purple-900/40`}
        />
      ) : (
        <div
          className={`${sizeClasses[size] || sizeClasses.md} rounded-full flex items-center justify-center font-bold text-white shadow-sm ${
            isGroup
              ? 'bg-gradient-to-br from-indigo-500 to-purple-600'
              : 'bg-gradient-to-br from-violet-600 to-purple-700'
          }`}
        >
          {initial}
        </div>
      )}
      {isOnline && (
        <span
          className={`absolute bottom-0 right-0 ${dotSizes[size] || dotSizes.md} rounded-full bg-emerald-500 border-white dark:border-gray-900`}
          title="Online"
        />
      )}
    </div>
  )
}
