import type { ReactNode, SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function base({ size = 16, ...props }: IconProps, children: ReactNode) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  )
}

export const IconDashboard = (p: IconProps) =>
  base(p, <><rect x="3" y="3" width="7" height="9" rx="1" /><rect x="14" y="3" width="7" height="5" rx="1" /><rect x="14" y="12" width="7" height="9" rx="1" /><rect x="3" y="16" width="7" height="5" rx="1" /></>)
export const IconCosts = (p: IconProps) =>
  base(p, <><path d="M12 2v20" /><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></>)
export const IconAccounts = (p: IconProps) =>
  base(p, <><path d="M3 21h18" /><path d="M5 21V7l7-4 7 4v14" /><path d="M9 21v-6h6v6" /></>)
export const IconInventory = (p: IconProps) =>
  base(p, <><path d="M21 8 12 3 3 8l9 5 9-5Z" /><path d="m3 13 9 5 9-5" /><path d="m3 18 9 5 9-5" /></>)
export const IconReconcile = (p: IconProps) =>
  base(p, <><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></>)
export const IconSimulator = (p: IconProps) =>
  base(p, <><rect x="4" y="2" width="16" height="20" rx="2" /><path d="M8 6h8" /><path d="M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h4" /></>)
export const IconLogout = (p: IconProps) =>
  base(p, <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></>)
export const IconCheck = (p: IconProps) => base(p, <path d="M20 6 9 17l-5-5" />)
export const IconAlert = (p: IconProps) =>
  base(p, <><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4M12 17h.01" /></>)
export const IconX = (p: IconProps) => base(p, <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>)
export const IconMinus = (p: IconProps) => base(p, <path d="M5 12h14" />)
export const IconPlus = (p: IconProps) => base(p, <><path d="M12 5v14" /><path d="M5 12h14" /></>)
export const IconTrash = (p: IconProps) =>
  base(p, <><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /></>)
export const IconRefresh = (p: IconProps) =>
  base(p, <><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></>)
export const IconChevron = (p: IconProps) => base(p, <path d="m9 18 6-6-6-6" />)
export const IconBolt = (p: IconProps) => base(p, <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z" />)
export const IconInbox = (p: IconProps) =>
  base(p, <><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1Z" /></>)
export const IconLock = (p: IconProps) =>
  base(p, <><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></>)
export const IconInfo = (p: IconProps) =>
  base(p, <><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></>)
export const IconSave = (p: IconProps) =>
  base(p, <><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" /><path d="M17 21v-8H7v8M7 3v5h8" /></>)
export const IconMenu = (p: IconProps) => base(p, <><path d="M4 6h16" /><path d="M4 12h16" /><path d="M4 18h16" /></>)
export const IconSearch = (p: IconProps) => base(p, <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>)
export const IconArrowRight = (p: IconProps) => base(p, <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>)
export const IconTrendUp = (p: IconProps) => base(p, <><path d="m22 7-8.5 8.5-5-5L2 17" /><path d="M16 7h6v6" /></>)
export const IconTrendDown = (p: IconProps) => base(p, <><path d="m22 17-8.5-8.5-5 5L2 7" /><path d="M16 17h6v-6" /></>)
export const IconClock = (p: IconProps) => base(p, <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>)
export const IconWallet = (p: IconProps) =>
  base(p, <><path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" /><path d="M16 14h.01" /></>)
export const IconShield = (p: IconProps) =>
  base(p, <><path d="M12 22s8-3.5 8-10V5l-8-3-8 3v7c0 6.5 8 10 8 10Z" /><path d="m9 12 2 2 4-4" /></>)
export const IconActivity = (p: IconProps) => base(p, <path d="M22 12h-4l-3 9L9 3l-3 9H2" />)
