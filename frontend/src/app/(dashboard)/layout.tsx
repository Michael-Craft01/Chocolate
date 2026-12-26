import { Sidebar } from "@/components/sidebar";
import { AuthGuard } from "@/components/auth-guard";
import { CommandPalette } from "@/components/CommandPalette";
import { ActiveCycleListener } from "@/components/dashboard/ActiveCycleListener";

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <AuthGuard>
      <ActiveCycleListener />
      <div className="app-canvas flex h-screen text-foreground selection:bg-primary/20 font-sans overflow-hidden">
        <CommandPalette />
        <Sidebar />
        <main className="flex-1 overflow-y-auto pt-20 lg:pt-8 pb-12 px-5 sm:px-8 lg:px-10 custom-scrollbar">
          <div className="w-full max-w-6xl mx-auto">{children}</div>
        </main>
      </div>
    </AuthGuard>
  );
}
