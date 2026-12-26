"use client";

import React from "react";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface DropdownOption {
  value: string;
  label: string;
}

interface NeuralDropdownProps {
  options: DropdownOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  icon?: React.ReactNode;
}

const EMPTY_SENTINEL = "__empty__";

export function NeuralDropdown({
  options,
  value,
  onChange,
  placeholder = "Select Option",
  className,
  icon,
}: NeuralDropdownProps) {
  const safeValue = value === "" ? EMPTY_SENTINEL : value;

  return (
    <Select
      value={safeValue}
      onValueChange={(next) => onChange(next === EMPTY_SENTINEL ? "" : next)}
    >
      <SelectTrigger
        className={cn("h-9 min-w-[140px] gap-2 text-xs font-medium app-glass", className)}
      >
        <span className="flex items-center gap-2 truncate">
          {icon && <span className="text-muted-foreground shrink-0">{icon}</span>}
          <SelectValue placeholder={placeholder} />
        </span>
      </SelectTrigger>
      <SelectContent className="z-[60]">
        {options.map((option) => (
          <SelectItem
            key={option.value || EMPTY_SENTINEL}
            value={option.value === "" ? EMPTY_SENTINEL : option.value}
            className="text-xs"
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
