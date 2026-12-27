"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

interface CycleRun {
  id: string;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "PARTIAL";
  leadsFound: number;
  maxLeads: number;
  campaign?: {
    name: string;
  };
}

interface Lead {
  id: string;
  createdAt: string;
  business: {
    name: string;
    category?: string | null;
    address?: string | null;
  };
  campaign?: {
    name: string;
  };
}

const ACTIVE_POLL_MS = 6000;
const IDLE_POLL_MS = 15000;

export function ActiveCycleListener() {
  const router = useRouter();

  // Track seen leads and cycles to prevent duplicate toasts without triggering effect re-runs.
  const seenLeadsRef = useRef<Set<string>>(new Set());
  const cyclesStateRef = useRef<Map<string, { status: string; leadsFound: number }>>(new Map());
  const isInitialLoadRef = useRef(true);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isMounted = true;

    async function checkSourcingUpdates() {
      let hasRunningOrQueued = false;

      try {
        // 1. Fetch latest cycle runs
        const cyclesRes = await fetch("/api/cycles?limit=5");
        if (cyclesRes.ok && isMounted) {
          const cycles: CycleRun[] = await cyclesRes.json();

          const runningOrQueued = cycles.find(
            (c) => c.status === "RUNNING" || c.status === "QUEUED"
          );
          hasRunningOrQueued = Boolean(runningOrQueued);

          // Process status transitions
          cycles.forEach((cycle) => {
            const prevState = cyclesStateRef.current.get(cycle.id);
            const campaignName = cycle.campaign?.name || "Lead Campaign";

            if (prevState) {
              if (prevState.status !== cycle.status) {
                if (cycle.status === "RUNNING") {
                  toast.info("Discovery Agent Online", {
                    description: `Campaign "${campaignName}" is actively sweeping search surfaces...`,
                  });
                } else if (cycle.status === "COMPLETED") {
                  toast.success("Discovery Complete!", {
                    description: `Sourced ${cycle.leadsFound} qualified prospects for "${campaignName}".`,
                    action: {
                      label: "View Leads",
                      onClick: () => router.push("/leads"),
                    },
                    duration: 8000,
                  });
                } else if (cycle.status === "FAILED" || cycle.status === "PARTIAL") {
                  toast.warning("Discovery Cycle Complete", {
                    description: `Sourced ${cycle.leadsFound} prospects for "${campaignName}" before completion/pause.`,
                    action: {
                      label: "View Leads",
                      onClick: () => router.push("/leads"),
                    },
                  });
                }
              }
            } else if (!isInitialLoadRef.current) {
              if (cycle.status === "QUEUED") {
                toast.info("Discovery Cycle Queued", {
                  description: `Initializing AI sourcing runner for "${campaignName}"...`,
                });
              } else if (cycle.status === "RUNNING") {
                toast.info("Discovery Sweep Triggered", {
                  description: `Campaign "${campaignName}" search agent is now online.`,
                });
              }
            }

            cyclesStateRef.current.set(cycle.id, {
              status: cycle.status,
              leadsFound: cycle.leadsFound,
            });
          });

          // 2. Fetch latest leads to toast newly discovered ones while a cycle is active
          if (runningOrQueued) {
            const leadsRes = await fetch("/api/leads?limit=10");
            if (leadsRes.ok && isMounted) {
              const data = await leadsRes.json();
              const leads: Lead[] = data.leads || [];

              leads.forEach((lead) => {
                const isNew = !seenLeadsRef.current.has(lead.id);
                seenLeadsRef.current.add(lead.id);

                if (isNew && !isInitialLoadRef.current) {
                  const name = lead.business.name;
                  const category = lead.business.category || "B2B Prospect";
                  const location = lead.business.address?.split(",")[0] || "Target Region";
                  const campaignName = lead.campaign?.name || "Launch";

                  toast.success("Lead Sourced!", {
                    description: `Found ${name} (${category}) matching "${campaignName}" in ${location}.`,
                    action: {
                      label: "View",
                      onClick: () => router.push("/leads"),
                    },
                    duration: 6000,
                  });
                }
              });
            }
          } else if (isInitialLoadRef.current) {
            const leadsRes = await fetch("/api/leads?limit=20");
            if (leadsRes.ok && isMounted) {
              const data = await leadsRes.json();
              const leads: Lead[] = data.leads || [];
              leads.forEach((l) => seenLeadsRef.current.add(l.id));
            }
          }

          if (isInitialLoadRef.current) {
            isInitialLoadRef.current = false;
          }
        }
      } catch (err) {
        console.error("[ActiveCycleListener] Polling failed:", err);
      }

      if (isMounted) {
        const nextDelay = hasRunningOrQueued ? ACTIVE_POLL_MS : IDLE_POLL_MS;
        timer = setTimeout(checkSourcingUpdates, nextDelay);
      }
    }

    async function bootstrap() {
      try {
        // Only agency ADMIN users run B2B discovery cycles; avoid polling for CLIENT accounts.
        const meRes = await fetch("/api/me");
        if (!meRes.ok || !isMounted) return;
        const me = (await meRes.json()) as { role?: string };
        if (me.role !== "ADMIN") return;
      } catch {
        return;
      }

      if (isMounted) {
        void checkSourcingUpdates();
      }
    }

    void bootstrap();

    return () => {
      isMounted = false;
      if (timer) clearTimeout(timer);
    };
  }, [router]);

  return null; // Side-effect only component
}
