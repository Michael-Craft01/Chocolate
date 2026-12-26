"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  MapPin,
  Trash2,
  Phone,
  Globe,
  CheckCircle2,
  Copy,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  ExternalLink,
  Mail,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

function cleanOutreachMessage(text: string) {
  const cleaned = (text || "")
    .replace(/<thought>[\s\S]*?<\/thought>/gi, "")
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, "")
    .replace(/```[\w-]*\n?/g, "")
    .replace(/<\/?email>/gi, "")
    .replace(/\*\*(Opening|The Hook\/Pain Point|The Solution|Call to Action|CTA|Subject):\*\*:?/gi, "")
    .replace(/^\s*[-*]\s+\*\*[^*\n]+:\*\*\s*/gm, "")
    .replace(/^\s*[-*]\s*(Opening|The Hook\/Pain Point|The Solution|Call to Action|CTA|Subject):\s*/gim, "")
    .replace(/^\s*`+\s*/gm, "")
    .replace(/\s*`+\s*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const firstGreeting = cleaned.search(/\b(hi|hello|good day|hey|greetings)\b/i);
  if (firstGreeting > 0) return cleaned.slice(firstGreeting).trim();
  return cleaned;
}

interface LeadRowItem {
  id: string;
  campaign?: { name?: string };
  industry?: string;
  painPoint?: string;
  suggestedMessage?: string;
  score?: number;
  business: {
    name: string;
    phone?: string;
    email?: string;
    website?: string;
    companySize?: string;
  };
}

export function LeadRow({
  lead,
  handleDelete,
  copyFullIntel,
  copiedId,
}: {
  lead: LeadRowItem;
  idx?: number;
  handleDelete: (id: string) => void;
  copyFullIntel: (lead: LeadRowItem) => void;
  copiedId: string | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const outreachMessage = cleanOutreachMessage(lead.suggestedMessage || "");

  return (
    <Card className="surface-card rounded-2xl border-0 py-0 gap-0 overflow-hidden transition-all">
      <div
        className="flex items-center justify-between gap-4 p-4 cursor-pointer"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex flex-wrap items-center gap-6 flex-1 min-w-0">
          <div className="flex flex-col gap-0.5 min-w-[180px] flex-1">
            <span className="text-[11px] font-medium text-muted-foreground truncate">
              {lead.campaign?.name === "Main Engine"
                ? "General"
                : lead.campaign?.name || "Sweep"}
            </span>
            <h3 className="text-sm font-semibold text-foreground truncate">{lead.business.name}</h3>
          </div>

          <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-[120px]">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{lead.industry || "General"}</span>
            {lead.business.companySize && (
              <Badge variant="secondary" className="text-[10px]">
                {lead.business.companySize}
              </Badge>
            )}
          </div>

          <div className="flex flex-col gap-0.5 text-xs text-muted-foreground min-w-[160px]">
            {lead.business.phone && (
              <div className="flex items-center gap-1.5 text-foreground">
                <Phone className="h-3 w-3 shrink-0" />
                <span className="tabular-nums">{lead.business.phone}</span>
              </div>
            )}
            {lead.business.email && (
              <div className="flex items-center gap-1.5 truncate">
                <Mail className="h-3 w-3 shrink-0" />
                <span className="truncate">{lead.business.email}</span>
              </div>
            )}
            {lead.business.website && (
              <div className="flex items-center gap-1.5 truncate">
                <Globe className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {lead.business.website.replace(/https?:\/\//, "").split("/")[0]}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={(e) => {
              e.stopPropagation();
              handleDelete(lead.id);
            }}
            aria-label="Delete lead"
            className="text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
          <div className="h-8 w-8 flex items-center justify-center text-muted-foreground">
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </div>
        </div>
      </div>

      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <Separator />
            <CardContent className="p-5 flex flex-col lg:flex-row gap-6">
              <div className="flex-1 flex flex-col gap-4">
                {lead.painPoint && (
                  <div className="space-y-1">
                    <span className="text-[11px] font-medium text-muted-foreground">Pain Point</span>
                    <p className="text-sm font-medium text-foreground">{lead.painPoint}</p>
                  </div>
                )}

                {outreachMessage && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Suggested Message
                    </span>
                    <p className="text-xs text-muted-foreground leading-relaxed p-4 rounded-lg border border-border/60 bg-background/50">
                      {outreachMessage}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2 lg:w-60 shrink-0">
                <div className="rounded-lg border border-border/60 bg-background/50 p-3 flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Match Score</span>
                  <span className="text-lg font-bold tabular-nums text-foreground">
                    {(lead.score || 8.5).toFixed(1)}
                  </span>
                </div>

                {lead.business.phone && (
                  <Button asChild size="sm" className="rounded-full bg-foreground text-background hover:bg-foreground/90 font-semibold">
                    <a
                      href={`https://wa.me/${lead.business.phone.replace(/\D/g, "")}?text=${encodeURIComponent(outreachMessage)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>WhatsApp</span>
                    </a>
                  </Button>
                )}

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => copyFullIntel(lead)}
                  className="rounded-full"
                >
                  {copiedId === lead.id ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedId === lead.id ? "Copied" : "Copy Details"}</span>
                </Button>

                {lead.business.website && (
                  <Button asChild variant="ghost" size="sm">
                    <a href={lead.business.website} target="_blank" rel="noopener noreferrer">
                      <span>Website</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </Button>
                )}
              </div>
            </CardContent>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}
