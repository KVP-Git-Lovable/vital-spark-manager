import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

interface VendorComboboxProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /**
   * What `value` is, and what onChange hands back.
   *
   * "id" (the default, and what Pharma has always used) works in vendor ids,
   * because pharma_inventory.supplier stores a uuid.
   *
   * "name" works in names, for a column that stores one. Expenses was binding
   * expenses.vendor_name - a text column - to the id mode, so choosing a
   * vendor would have written a uuid into it where the clinic expected a name.
   */
  mode?: "id" | "name";
  /**
   * Let a name that is not in the vendor master be used as typed. Only
   * meaningful in name mode: an id cannot be invented.
   */
  allowCustom?: boolean;
}

export function VendorCombobox({
  value,
  onChange,
  placeholder = "Select vendor...",
  mode = "id",
  allowCustom = false,
}: VendorComboboxProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const { data: vendors = [] } = useQuery({
    queryKey: ["vendors-list"],
    queryFn: async () => {
      const { data, error } = await supabase.from("vendors").select("id, name").order("name");
      if (error) throw error;
      return data || [];
    },
  });

  // The dropdown is portalled to the body, so when it opens inside a Dialog or
  // Sheet that container's scroll lock swallows wheel events over the list -
  // clicks work, the mouse wheel does nothing. `modal` gives the popover its own
  // lock, which restores scrolling. Verified in a browser; dropping it silently
  // breaks scrolling on long lists.
  return (
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between font-normal">
          {(mode === "name" ? value : vendors.find((v) => v.id === value)?.name) ||
            <span className="text-muted-foreground">{placeholder}</span>}
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
        <Command>
          <CommandInput placeholder="Search vendors..." value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty>
              {allowCustom && mode === "name" && search.trim()
                ? "Press the option above to use this name."
                : "No vendor found."}
            </CommandEmpty>
            <CommandGroup>
              {value && (
                <CommandItem value="__clear__" onSelect={() => { onChange(""); setOpen(false); }}>
                  <span className="text-muted-foreground">Clear selection</span>
                </CommandItem>
              )}
              {/* A name the master does not hold. Offered first, because by
                  the time somebody has typed it they have already looked. */}
              {allowCustom && mode === "name" && search.trim() &&
                !vendors.some((v) => v.name.toLowerCase() === search.trim().toLowerCase()) && (
                <CommandItem
                  value={`__use__${search}`}
                  onSelect={() => { onChange(search.trim()); setSearch(""); setOpen(false); }}
                >
                  <Check className="mr-2 h-4 w-4 opacity-0" />
                  Use &ldquo;{search.trim()}&rdquo;
                </CommandItem>
              )}
              {vendors.map((v) => {
                const picked = mode === "name" ? value === v.name : value === v.id;
                return (
                  <CommandItem
                    key={v.id}
                    value={v.name}
                    onSelect={() => { onChange(mode === "name" ? v.name : v.id); setSearch(""); setOpen(false); }}
                  >
                    <Check className={cn("mr-2 h-4 w-4", picked ? "opacity-100" : "opacity-0")} />
                    {v.name}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
