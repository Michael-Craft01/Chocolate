"use client";

import React, { useState } from "react";
import { ArrowRight, ArrowLeft, Upload, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ElaborateButton } from "@/components/ElaborateButton";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";

export interface FieldConfig {
  key: string;
  label: string;
  placeholder?: string;
  type: "text" | "textarea" | "select" | "list_upload";
  options?: { value: string; label: string }[];
  aiRefineField?: string;
  aiRefineContextKeys?: string[];
  fileUploadKey?: "locations" | "industries";
  helperText?: string;
}

export interface StepConfig {
  title: string;
  description: string;
  fields: FieldConfig[];
}

interface QuestionnaireModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  steps: StepConfig[];
  data: Record<string, any>;
  onChange: (updater: (prev: any) => any) => void;
  onSubmit: () => void;
  submitLabel?: string;
  loading?: boolean;
}

export function QuestionnaireModal({
  isOpen,
  onClose,
  title,
  steps,
  data,
  onChange,
  onSubmit,
  submitLabel = "Submit",
  loading = false,
}: QuestionnaireModalProps) {
  const [currentStep, setCurrentStep] = useState(0);

  const currentStepConfig = steps[currentStep];
  const isLastStep = currentStep === steps.length - 1;
  const progressPercent = Math.round(((currentStep + 1) / steps.length) * 100);

  const handleNext = () => {
    const currentFields = currentStepConfig?.fields || [];
    for (const field of currentFields) {
      const val = data[field.key];
      if (field.key === "productName" && (!val || !String(val).trim())) {
        toast.error("Offer title is required");
        return;
      }
      if (
        (field.key === "senderName" ||
          field.key === "senderRole" ||
          field.key === "companyName") &&
        (!val || !String(val).trim())
      ) {
        toast.error(`${field.label} is required`);
        return;
      }
    }

    if (isLastStep) {
      onSubmit();
    } else {
      setCurrentStep((prev) => prev + 1);
    }
  };

  const handlePrev = () => {
    if (currentStep > 0) setCurrentStep((prev) => prev - 1);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>, fieldKey: string) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return;
      const parsed = text
        .split(/[\n\r,;\t]+/)
        .map((item) => item.trim())
        .filter((item) => item.length > 0 && !item.startsWith('"') && !item.endsWith('"'));
      onChange((prev: Record<string, any>) => ({ ...prev, [fieldKey]: parsed.join(", ") }));
      toast.success(`Imported ${parsed.length} items`);
    };
    reader.readAsText(file);
  };

  const buildAiContext = (keys?: string[]) => {
    if (!keys) return undefined;
    const ctx: Record<string, any> = {};
    for (const k of keys) ctx[k] = data[k];
    return ctx;
  };

  return (
    <Dialog open={isOpen} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-2xl rounded-2xl p-0 gap-0 overflow-hidden max-h-[90vh] flex flex-col">
        <DialogHeader className="p-6 pb-4">
          <DialogTitle className="text-lg font-bold tracking-tight">{title}</DialogTitle>
        </DialogHeader>

        <div className="w-full bg-muted h-1">
          <div
            className="bg-primary h-full transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        <div className="p-6 flex-1 overflow-y-auto flex flex-col gap-5">
          <div className="space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-primary">
              Step {currentStep + 1} of {steps.length}
            </span>
            <h3 className="text-xl font-bold text-foreground">{currentStepConfig?.title}</h3>
          </div>

          <div className="flex flex-col gap-4">
            {currentStepConfig?.fields.map((field) => {
              const value = String(data[field.key] || "");
              const showAi =
                Boolean(field.aiRefineField) ||
                ((field.type === "text" ||
                  field.type === "textarea" ||
                  field.type === "list_upload") &&
                  !/webhook|password|secret|token|key|api|link|url|website/i.test(field.key));

              return (
                <div key={field.key} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={`q-${field.key}`} className="text-xs font-medium">
                      {field.label}
                    </Label>
                    {showAi && (
                      <ElaborateButton
                        field={field.aiRefineField || field.label}
                        currentValue={value}
                        context={buildAiContext(
                          field.aiRefineContextKeys ||
                            Object.keys(data).filter(
                              (k) =>
                                k !== field.key &&
                                !/webhook|password|secret|token|key|api|link|url|website/i.test(k)
                            )
                        )}
                        onElaborated={(val) =>
                          onChange((prev: Record<string, any>) => ({ ...prev, [field.key]: val }))
                        }
                      />
                    )}
                  </div>

                  {field.type === "text" && (
                    <Input
                      id={`q-${field.key}`}
                      type="text"
                      placeholder={field.placeholder}
                      value={value}
                      onChange={(e) =>
                        onChange((prev: Record<string, any>) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      className="h-10"
                    />
                  )}

                  {field.type === "textarea" && (
                    <Textarea
                      id={`q-${field.key}`}
                      rows={4}
                      placeholder={field.placeholder}
                      value={value}
                      onChange={(e) =>
                        onChange((prev: Record<string, any>) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                    />
                  )}

                  {field.type === "select" && field.options && (
                    <Select
                      value={value || field.options[0]?.value}
                      onValueChange={(val) =>
                        onChange((prev: Record<string, any>) => ({ ...prev, [field.key]: val }))
                      }
                    >
                      <SelectTrigger id={`q-${field.key}`} className="w-full h-10">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="z-[60]">
                        {field.options.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}

                  {field.type === "list_upload" && (
                    <div className="flex items-center gap-2">
                      <Input
                        id={`q-${field.key}`}
                        type="text"
                        placeholder={field.placeholder}
                        value={value}
                        onChange={(e) =>
                          onChange((prev: Record<string, any>) => ({
                            ...prev,
                            [field.key]: e.target.value,
                          }))
                        }
                        className="flex-1 h-10"
                      />
                      {field.fileUploadKey && (
                        <Button asChild variant="outline" size="sm" className="h-10 shrink-0">
                          <label className="cursor-pointer">
                            <Upload className="h-3.5 w-3.5" />
                            <span>Import</span>
                            <input
                              type="file"
                              accept=".txt,.csv"
                              onChange={(e) => handleFileUpload(e, field.key)}
                              className="hidden"
                            />
                          </label>
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <Separator />

        <div className="p-4 px-6 flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handlePrev}
            disabled={currentStep === 0}
            className="rounded-full"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleNext}
            disabled={loading}
            className="rounded-full bg-foreground text-background hover:bg-foreground/90 font-semibold px-4"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : isLastStep ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <ArrowRight className="h-3.5 w-3.5" />
            )}
            <span>{loading ? "Saving..." : isLastStep ? submitLabel : "Continue"}</span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
