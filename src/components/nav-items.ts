import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  Inbox,
  Store,
  PlusCircle,
  Receipt,
  Activity,
  BarChart3,
  Tags,
  Settings,
  Users,
  ScrollText,
  Globe,
  Megaphone,
  Ticket,
  Star,
  Bug,
  Radio,
  FileDown,
  Sparkles,
  Gift,
  Headset,
  UserCircle,
  Wallet,
  Mail,
  MapPin,
  Eye,
} from "lucide-react";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Shown as a small pill next to the label when > 0 (e.g. pending applications). */
  badgeKey?: "pendingApplications" | "pendingInfluencerApplications" | "pendingBugReports";
  /** Hidden from Support and Read-Only staff -- these pages redirect them away server-side too (is_finance_staff()). */
  financeOnly?: boolean;
  /** Restricted to Super Admin only. */
  superAdminOnly?: boolean;
};

export type NavSection = {
  label: string;
  items: NavItem[];
};

export const NAV_SECTIONS: NavSection[] = [
  {
    label: "",
    items: [{ label: "Overview", href: "/", icon: LayoutDashboard }],
  },
  {
    label: "Vendors",
    items: [
      { label: "Applications", href: "/applications", icon: Inbox, badgeKey: "pendingApplications" },
      { label: "All Vendors", href: "/vendors", icon: Store },
      { label: "Create Store", href: "/vendors/new", icon: PlusCircle },
      { label: "Vendor Accounts", href: "/accounts", icon: Users },
    ],
  },
  {
    label: "Management",
    items: [
      { label: "Coupons", href: "/coupons", icon: Ticket },
      { label: "Reviews", href: "/reviews", icon: Star },
      { label: "Bug Reports", href: "/bugs", icon: Bug, badgeKey: "pendingBugReports" },
      { label: "Support", href: "/support", icon: Headset },
      { label: "Customer Locations", href: "/locations", icon: MapPin, superAdminOnly: true },
    ],
  },
  {
    label: "Marketing & Social",
    items: [
      { label: "Email Control Center", href: "/marketing/email", icon: Mail },
      { label: "Announcements", href: "/announcements", icon: Radio },
      {
        label: "Influencers",
        href: "/influencers",
        icon: Megaphone,
        badgeKey: "pendingInfluencerApplications",
      },
    ],
  },
  {
    label: "Insights",
    items: [
      { label: "Rewards & Referrals", href: "/loyalty", icon: Gift },
      { label: "Analytics", href: "/analytics", icon: BarChart3 },
      { label: "Visitor Intelligence", href: "/visitors", icon: Eye, superAdminOnly: true },
      { label: "Tenant Health", href: "/health", icon: Activity },
      { label: "Reports", href: "/reports", icon: FileDown },
      { label: "AI Assistant", href: "/assistant", icon: Sparkles },
    ],
  },
  {
    label: "Finance",
    items: [
      { label: "Platform Fees", href: "/platform-fees", icon: Wallet, financeOnly: true },
      { label: "Settlements", href: "/settlements", icon: Receipt, financeOnly: true },
      { label: "Pricing Plans", href: "/pricing", icon: Tags, financeOnly: true },
    ],
  },
  {
    label: "Settings",
    items: [
      { label: "My Account", href: "/account", icon: UserCircle },
      { label: "Website Content", href: "/website", icon: Globe },
      { label: "Platform Settings", href: "/settings", icon: Settings },
      { label: "Staff", href: "/staff", icon: Users },
      { label: "Founder Access", href: "/owner-management", icon: Users, superAdminOnly: true },
      { label: "Audit Log", href: "/audit-log", icon: ScrollText },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_SECTIONS.flatMap((s) => s.items);
