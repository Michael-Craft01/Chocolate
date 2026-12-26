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
      <div className="flex h-screen bg-transparent text-foreground selection:bg-primary/30 font-sans">
        <CommandPalette />

        <Sidebar />

        <main className="flex-1 overflow-y-auto bg-background pt-16 lg:pt-8 pb-12 px-6 lg:px-10 custom-scrollbar">
          <div className="w-full max-w-6xl mx-auto">{children}</div>
        </main>
      </div>
    </AuthGuard>
  );
}
