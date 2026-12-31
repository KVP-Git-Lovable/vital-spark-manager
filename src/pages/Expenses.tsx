import { formatMoney } from "@/lib/currency";
import { Progress } from "@/components/ui/progress";
import { budgetLines, budgetTotals, periodOf } from "@/lib/expenseBudget";
import { balanceAfter, isPettyCash, pettyCashState, PETTY_CASH_MODE } from "@/lib/pettyCash";
import { activeRange, budgetComparisonApplies, rangeLabel, waitingForDates, type RangeMode } from "@/lib/expenseRange";
import { expenseExportFileName, expenseExportRows, exportTotal } from "@/lib/expenseExport";
import { DateInput } from "@/components/shared/DateInput";
import { numVal } from "@/lib/numberInput";
import { useState, useEffect, useCallback } from "react";
import { VendorCombobox } from "@/components/shared/VendorCombobox";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { moveToTrash } from "@/lib/trash";
import { toast } from "sonner";
import { format } from "date-fns";
import {
  Plus, Search, Upload, Loader2, Trash2, Edit, Eye, Receipt,
  FileText, IndianRupee, Filter, X, Sparkles, Download, Target, Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";

const paymentModes = ["Cash", PETTY_CASH_MODE, "Card", "UPI", "Bank Transfer", "Cheque"];

interface ExpenseCategory {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
}

interface Expense {
  id: string;
  category_id: string | null;
  title: string;
  description: string | null;
  amount: number;
  expense_date: string;
  payment_mode: string | null;
  vendor_name: string | null;
  reference_number: string | null;
  attachment_url: string | null;
  attachment_name: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  expense_categories?: ExpenseCategory | null;
}

const emptyExpense = {
  title: "", description: "", amount: 0, expense_date: format(new Date(), "yyyy-MM-dd"),
  payment_mode: "Cash", vendor_name: "", reference_number: "", notes: "", category_id: "",
};

const Expenses = () => {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [filterCategory, setFilterCategory] = useState("all");
  const [filterMonth, setFilterMonth] = useState(format(new Date(), "yyyy-MM"));
  const [rangeMode, setRangeMode] = useState<RangeMode>("month");
  const [customRange, setCustomRange] = useState({ from: "", to: "" });
  const range = activeRange(rangeMode, filterMonth, customRange);
  const showBudgets = budgetComparisonApplies(rangeMode);
  // The budget cards name a month; with the month box cleared there is none.
  const showBudgetCards = showBudgets && !!filterMonth;
  const needsDates = waitingForDates(rangeMode, customRange);
  const [showExpenseDialog, setShowExpenseDialog] = useState(false);
  const [showCategoryDialog, setShowCategoryDialog] = useState(false);
  const [showDetailSheet, setShowDetailSheet] = useState(false);
  const [selectedExpense, setSelectedExpense] = useState<Expense | null>(null);
  const [editingExpense, setEditingExpense] = useState<any>(emptyExpense);
  const [isEditing, setIsEditing] = useState(false);
  const [pettyAlreadyCounted, setPettyAlreadyCounted] = useState(0);
  const [newCategory, setNewCategory] = useState({ name: "", description: "" });
  const [showBudgetDialog, setShowBudgetDialog] = useState(false);
  const [showPettyDialog, setShowPettyDialog] = useState(false);
  const [pettyTopup, setPettyTopup] = useState({ amount: "", note: "", topup_date: format(new Date(), "yyyy-MM-dd") });
  /** Category id -> what is typed in its box. Text, so it can be emptied. */
  const [budgetDraft, setBudgetDraft] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);

  // Queries
  const { data: categories = [] } = useQuery({
    queryKey: ["expense_categories"],
    queryFn: async () => {
      const { data, error } = await supabase.from("expense_categories").select("*").order("name");
      if (error) throw error;
      return data as ExpenseCategory[];
    },
  });

  const { data: expenses = [], isLoading } = useQuery({
    queryKey: ["expenses", range?.from ?? "", range?.to ?? "", filterCategory, search, needsDates],
    queryFn: async () => {
      // A half-picked range is not "all time": list nothing until both dates
      // are in, so the table agrees with the cards above it.
      if (needsDates) return [];
      let query = supabase.from("expenses").select("*, expense_categories(*)").order("expense_date", { ascending: false });

      if (range) {
        query = query.gte("expense_date", range.from).lte("expense_date", range.to);
      }
      if (filterCategory && filterCategory !== "all") {
        query = query.eq("category_id", filterCategory);
      }
      if (search) {
        query = query.or(`title.ilike.%${search}%,vendor_name.ilike.%${search}%,reference_number.ilike.%${search}%`);
      }

      const { data, error } = await query;
      if (error) throw error;
      return data as Expense[];
    },
  });

  const { data: budgets = [] } = useQuery({
    queryKey: ["expense_budgets", filterMonth],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("expense_budgets").select("category_id, amount").eq("period", periodOf(filterMonth));
      if (error) throw error;
      return data as { category_id: string; amount: number }[];
    },
  });

  const { data: monthSpend = [] } = useQuery({
    queryKey: ["expenses-month-spend", range?.from ?? "", range?.to ?? ""],
    queryFn: async () => {
      if (!range) return [];
      const { data, error } = await supabase
        .from("expenses").select("category_id, amount")
        .gte("expense_date", range.from).lte("expense_date", range.to);
      if (error) throw error;
      return data as { category_id: string | null; amount: number }[];
    },
  });

  const { data: pettyTopups = [] } = useQuery({
    queryKey: ["petty_cash_topups"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("petty_cash_topups").select("id, topup_date, amount, note").order("topup_date", { ascending: false });
      if (error) throw error;
      return data as { id: string; topup_date: string; amount: number; note: string | null }[];
    },
  });

  // Deliberately NOT filtered by filterMonth. The float is a running total:
  // money put in during November is still in the tin in December, and a
  // "balance this month" would be wrong by every earlier top-up.
  const { data: pettySpend = [] } = useQuery({
    queryKey: ["expenses-petty-spend"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("expenses").select("amount").eq("payment_mode", PETTY_CASH_MODE);
      if (error) throw error;
      return data as { amount: number }[];
    },
  });

  const petty = pettyCashState(pettyTopups, pettySpend);

  const lines = budgetLines(categories, budgets, monthSpend);
  const totals = budgetTotals(lines);

  const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount), 0);

  const exportToExcel = async () => {
    // Loaded on the click rather than with the page: the whole sheet library
    // is about half a megabyte, and most visits never export anything.
    const XLSX = await import("xlsx");
    const rows = expenseExportRows(expenses as never);
    const label = rangeLabel(rangeMode, filterMonth, customRange);
    const sheet = XLSX.utils.json_to_sheet(rows);
    // A total under the last row, so the sheet says the same as the page.
    XLSX.utils.sheet_add_aoa(sheet, [["", "", "", "", "", "Total", exportTotal(rows)]], { origin: -1 });
    sheet["!cols"] = [{ wch: 12 }, { wch: 34 }, { wch: 22 }, { wch: 24 }, { wch: 14 }, { wch: 16 }, { wch: 12 }, { wch: 40 }];
    const book = XLSX.utils.book_new();
    // Excel refuses a sheet name over 31 characters or carrying []:*?/\\
    XLSX.utils.book_append_sheet(book, sheet, "Expenses");
    XLSX.writeFile(book, expenseExportFileName(label));
    toast.success(`${rows.length} expense${rows.length === 1 ? "" : "s"} exported`);
  };

  const openBudgets = () => {
    // Seed the boxes from what is already saved for this month, so opening
    // the dialog and pressing Save changes nothing.
    const draft: Record<string, string> = {};
    for (const b of budgets) draft[b.category_id] = String(Number(b.amount) || "");
    setBudgetDraft(draft);
    setShowBudgetDialog(true);
  };

  const addPettyTopup = useMutation({
    mutationFn: async () => {
      const amount = Number(pettyTopup.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("Enter how much went into the tin");
      const { error } = await supabase.from("petty_cash_topups").insert({
        amount, note: pettyTopup.note.trim() || null, topup_date: pettyTopup.topup_date,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["petty_cash_topups"] });
      setShowPettyDialog(false);
      setPettyTopup({ amount: "", note: "", topup_date: format(new Date(), "yyyy-MM-dd") });
      toast.success("Petty cash topped up");
    },
    onError: (e: any) => toast.error(e.message || "Could not record the top-up"),
  });

  const saveBudgets = useMutation({
    mutationFn: async () => {
      const period = periodOf(filterMonth);
      const rows = categories
        .map((c) => ({ category_id: c.id, period, amount: Number(budgetDraft[c.id] ?? "") }))
        .filter((r) => Number.isFinite(r.amount) && r.amount > 0);
      const keep = new Set(rows.map((r) => r.category_id));
      // A box cleared to nothing means "no budget", which is a deletion
      // rather than a zero - a zero budget reads as "overspent by everything".
      const drop = categories.map((c) => c.id).filter((id) => !keep.has(id));
      if (drop.length) {
        const { error } = await supabase.from("expense_budgets").delete()
          .eq("period", period).in("category_id", drop);
        if (error) throw error;
      }
      if (rows.length) {
        const { error } = await supabase.from("expense_budgets")
          .upsert(rows, { onConflict: "category_id,period" });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expense_budgets"] });
      setShowBudgetDialog(false);
      toast.success("Budgets saved");
    },
    onError: (e: any) => toast.error(e.message || "Could not save budgets"),
  });

  // Mutations
  const createCategory = useMutation({
    mutationFn: async (cat: { name: string; description: string }) => {
      const { data, error } = await supabase.from("expense_categories").insert({ name: cat.name, description: cat.description || null }).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["expense_categories"] });
      toast.success(`Category "${data.name}" created`);
      setNewCategory({ name: "", description: "" });
      setShowCategoryDialog(false);
      // Auto-select newly created category in expense form
      setEditingExpense((prev: any) => ({ ...prev, category_id: data.id }));
    },
    onError: (e: any) => toast.error(e.message || "Failed to create category"),
  });

  const saveExpense = useMutation({
    mutationFn: async (exp: any) => {
      const payload = {
        title: exp.title,
        description: exp.description || null,
        amount: Number(exp.amount),
        expense_date: exp.expense_date,
        payment_mode: exp.payment_mode || "Cash",
        vendor_name: exp.vendor_name || null,
        reference_number: exp.reference_number || null,
        notes: exp.notes || null,
        category_id: exp.category_id || null,
        attachment_url: exp.attachment_url || null,
        attachment_name: exp.attachment_name || null,
      };
      if (exp.id) {
        const { data, error } = await supabase.from("expenses").update(payload).eq("id", exp.id).select("*, expense_categories(*)").single();
        if (error) throw error;
        return data;
      } else {
        const { data, error } = await supabase.from("expenses").insert(payload).select("*, expense_categories(*)").single();
        if (error) throw error;
        return data;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      // The budget comparison and the petty cash balance read their own
      // queries, so they go stale on every save and delete unless told.
      qc.invalidateQueries({ queryKey: ["expenses-month-spend"] });
      qc.invalidateQueries({ queryKey: ["expenses-petty-spend"] });
      toast.success(isEditing ? "Expense updated" : "Expense added");
      setShowExpenseDialog(false);
      setAttachmentFile(null);
    },
    onError: (e: any) => toast.error(e.message || "Failed to save expense"),
  });

  const deleteExpense = useMutation({
    mutationFn: async (id: string) => {
      const error: any = await moveToTrash("expenses", id).then(() => null).catch((e: any) => e);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      // The budget comparison and the petty cash balance read their own
      // queries, so they go stale on every save and delete unless told.
      qc.invalidateQueries({ queryKey: ["expenses-month-spend"] });
      qc.invalidateQueries({ queryKey: ["expenses-petty-spend"] });
      toast.success("Expense deleted");
      setShowDetailSheet(false);
    },
  });

  // File upload
  const uploadAttachment = async (file: File): Promise<{ url: string; name: string }> => {
    const ext = file.name.split(".").pop();
    const path = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const { error } = await supabase.storage.from("expense-attachments").upload(path, file);
    if (error) throw error;
    const { data: urlData } = supabase.storage.from("expense-attachments").getPublicUrl(path);
    return { url: urlData.publicUrl, name: file.name };
  };

  // Parse attachment with AI
  const parseAttachment = async (imageUrl: string) => {
    setParsing(true);
    try {
      const resp = await supabase.functions.invoke("parse-expense", {
        body: { imageUrl },
      });
      if (resp.error) throw resp.error;
      const parsed = resp.data;

      // Auto-fill form fields from parsed data
      setEditingExpense((prev: any) => ({
        ...prev,
        title: parsed.title || prev.title,
        amount: parsed.amount || prev.amount,
        expense_date: parsed.expense_date || prev.expense_date,
        vendor_name: parsed.vendor_name || prev.vendor_name,
        reference_number: parsed.reference_number || prev.reference_number,
        notes: parsed.notes || prev.notes,
        payment_mode: parsed.payment_mode || prev.payment_mode,
      }));

      // Try to match category suggestion
      if (parsed.category_suggestion) {
        const match = categories.find(c => c.name.toLowerCase() === parsed.category_suggestion.toLowerCase());
        if (match) {
          setEditingExpense((prev: any) => ({ ...prev, category_id: match.id }));
        } else {
          // Suggest creating the category
          toast.info(`Suggested category "${parsed.category_suggestion}" not found. You can create it.`, { duration: 5000 });
          setNewCategory({ name: parsed.category_suggestion, description: "" });
        }
      }

      toast.success("Receipt parsed! Please review the auto-filled details.");
    } catch (e: any) {
      console.error(e);
      toast.error("Could not parse attachment. Please fill details manually.");
    } finally {
      setParsing(false);
    }
  };

  const handleAttachmentChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAttachmentFile(file);
    setUploading(true);
    try {
      const { url, name } = await uploadAttachment(file);
      setEditingExpense((prev: any) => ({ ...prev, attachment_url: url, attachment_name: name }));
      toast.success("File uploaded");

      // If it's an image, offer to parse it
      if (file.type.startsWith("image/") || file.type === "application/pdf") {
        await parseAttachment(url);
      }
    } catch (err: any) {
      toast.error("Upload failed: " + (err.message || "Unknown error"));
    } finally {
      setUploading(false);
    }
  };

  const openNewExpense = () => {
    setPettyAlreadyCounted(0);
    setEditingExpense({ ...emptyExpense });
    setIsEditing(false);
    setAttachmentFile(null);
    setShowExpenseDialog(true);
  };

  const openEditExpense = (exp: Expense) => {
    setEditingExpense({
      id: exp.id,
      title: exp.title,
      description: exp.description || "",
      amount: exp.amount,
      expense_date: exp.expense_date,
      payment_mode: exp.payment_mode || "Cash",
      vendor_name: exp.vendor_name || "",
      reference_number: exp.reference_number || "",
      notes: exp.notes || "",
      category_id: exp.category_id || "",
      attachment_url: exp.attachment_url || "",
      attachment_name: exp.attachment_name || "",
    });
    setPettyAlreadyCounted(isPettyCash(exp.payment_mode) ? Number(exp.amount) || 0 : 0);
    setIsEditing(true);
    setShowExpenseDialog(true);
    setShowDetailSheet(false);
  };

  const categoryMap = Object.fromEntries(categories.map(c => [c.id, c.name]));

  // Summary by category
  const categoryTotals = expenses.reduce<Record<string, number>>((acc, e) => {
    const catName = e.category_id ? (categoryMap[e.category_id] || "Uncategorized") : "Uncategorized";
    acc[catName] = (acc[catName] || 0) + Number(e.amount);
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Expenses</h1>
          <p className="text-muted-foreground text-sm">Track and manage clinic expenses</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={openBudgets}>
            <Target className="h-4 w-4 mr-1" /> Set Budgets
          </Button>
          <Button variant="outline" size="sm" onClick={() => setShowCategoryDialog(true)}>
            <FileText className="h-4 w-4 mr-1" /> Manage Categories
          </Button>
          <Button size="sm" onClick={openNewExpense}>
            <Plus className="h-4 w-4 mr-1" /> Add Expense
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${showBudgetCards ? "lg:grid-cols-4" : ""}`}>
        {/* Budgets are monthly, so these two cards only appear in month
            mode: over a date range they compared one month's budget with
            the whole range's spending. */}
        {showBudgetCards && (
        <Card className="stat-card">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                <Target className="h-5 w-5 text-primary" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Budget ({format(new Date(filterMonth + "-01"), "MMM yyyy")})</p>
                <p className="text-xl font-bold tabular-nums truncate">
                  {totals.budget > 0 ? formatMoney(totals.budget) : "Not set"}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        )}
        <Card className="stat-card">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-destructive/10 flex items-center justify-center shrink-0">
                <IndianRupee className="h-5 w-5 text-destructive" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Spent · {rangeLabel(rangeMode, filterMonth, customRange)}</p>
                <p className="text-xl font-bold tabular-nums truncate">{formatMoney(totals.actual)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        {showBudgetCards && (
        <Card className="stat-card">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className={`h-10 w-10 rounded-lg flex items-center justify-center shrink-0 ${totals.over ? "bg-destructive/10" : "bg-[hsl(var(--success))]/10"}`}>
                <Wallet className={`h-5 w-5 ${totals.over ? "text-destructive" : "text-[hsl(var(--success))]"}`} />
              </div>
              <div className="min-w-0">
                {/* "Over by" rather than a minus sign: a negative amount in a
                    box labelled "Left" is read as the opposite of what it is. */}
                <p className="text-xs text-muted-foreground">{totals.over ? "Over budget by" : "Left to spend"}</p>
                <p className={`text-xl font-bold tabular-nums truncate ${totals.over ? "text-destructive" : ""}`}>
                  {totals.budget > 0 ? formatMoney(Math.abs(totals.remaining)) : "—"}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        )}
        <Card className="stat-card">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-accent flex items-center justify-center shrink-0">
                <Receipt className="h-5 w-5 text-accent-foreground" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Entries · {rangeLabel(rangeMode, filterMonth, customRange)}</p>
                <p className="text-xl font-bold tabular-nums">{monthSpend.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* The petty cash float. All time, never the month picker.
          Shown even when the tin has never been used: the Top up button is
          the only way to record the FIRST top-up, and hiding the card until
          there had been one made that impossible. */}
      <Card className="stat-card">
          <CardContent className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className={`h-10 w-10 rounded-lg flex items-center justify-center shrink-0 ${petty.overdrawn ? "bg-destructive/10" : "bg-primary/10"}`}>
                  <Wallet className={`h-5 w-5 ${petty.overdrawn ? "text-destructive" : "text-primary"}`} />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Petty cash in hand</p>
                  <p className={`text-xl font-bold tabular-nums ${petty.overdrawn ? "text-destructive" : ""}`}>
                    {formatMoney(petty.balance)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {petty.unused
                      ? "No top-up recorded yet"
                      : `${formatMoney(petty.toppedUp)} in · ${formatMoney(petty.spent)} spent`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {petty.overdrawn && (
                  <Badge variant="destructive" className="shrink-0">More spent than put in</Badge>
                )}
                <Button variant="outline" size="sm" onClick={() => setShowPettyDialog(true)}>
                  <Plus className="h-4 w-4 mr-1" /> Top up
                </Button>
              </div>
            </div>
          </CardContent>
      </Card>

      {/* Budget against actual, per category. Month mode only - see
          budgetComparisonApplies. */}
      {showBudgets && lines.length > 0 && (
        <Card className="stat-card">
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Budget against actual</p>
                <p className="text-xs text-muted-foreground">
                  {rangeLabel("month", filterMonth, {})}
                  {totals.budget === 0 && " · no budget set for this month yet"}
                </p>
              </div>
              {totals.percentUsed !== null && (
                <Badge variant={totals.over ? "destructive" : "secondary"} className="tabular-nums shrink-0">
                  {totals.percentUsed}% used
                </Badge>
              )}
            </div>
            <div className="space-y-3">
              {lines.map((l) => (
                <div key={l.categoryId || "none"} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate">{l.name}</span>
                    <span className="tabular-nums text-muted-foreground shrink-0">
                      {formatMoney(l.actual)}
                      {l.budget > 0 ? ` of ${formatMoney(l.budget)}` : " · no budget"}
                    </span>
                  </div>
                  {/* No bar where there is no budget: a full bar would say
                      "spent it all" and an empty one "spent nothing". */}
                  {l.percentUsed !== null && (
                    <Progress
                      value={l.percentUsed}
                      className={`h-2 ${l.over ? "[&>div]:bg-destructive" : ""}`}
                      aria-label={`${l.name}: ${l.percentUsed}% of budget used`}
                    />
                  )}
                  {l.over && (
                    <p className="text-xs text-destructive">Over by {formatMoney(Math.abs(l.remaining))}</p>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {!showBudgets && (
        <p className="text-xs text-muted-foreground">
          Budgets are set per calendar month, so the comparison is shown when you filter by month.
        </p>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search expenses..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Select value={rangeMode} onValueChange={(v) => setRangeMode(v as RangeMode)}>
          <SelectTrigger className="w-[140px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="month">By month</SelectItem>
            <SelectItem value="custom">Date range</SelectItem>
          </SelectContent>
        </Select>
        {rangeMode === "month" ? (
          <Input type="month" value={filterMonth} onChange={e => setFilterMonth(e.target.value)} className="w-auto" />
        ) : (
          <div className="flex items-center gap-2">
            <Input
              type="date" className="w-auto" aria-label="From date"
              value={customRange.from}
              onChange={(e) => setCustomRange((r) => ({ ...r, from: e.target.value }))}
            />
            <span className="text-sm text-muted-foreground">to</span>
            <Input
              type="date" className="w-auto" aria-label="To date"
              value={customRange.to}
              onChange={(e) => setCustomRange((r) => ({ ...r, to: e.target.value }))}
            />
          </div>
        )}
        <Button variant="outline" onClick={exportToExcel} disabled={expenses.length === 0} className="shrink-0">
          <Download className="h-4 w-4 mr-1" /> Excel
        </Button>
        <Select value={filterCategory} onValueChange={setFilterCategory}>
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder="All Categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            {categories.map(c => (
              <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Expenses Table */}
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Title</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Vendor</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead className="w-10"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={7} className="text-center py-8"><Loader2 className="h-5 w-5 animate-spin mx-auto" /></TableCell></TableRow>
              ) : expenses.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">{needsDates ? "Pick both dates to see expenses" : "No expenses found"}</TableCell></TableRow>
              ) : (
                expenses.map(exp => (
                  <TableRow key={exp.id} className="cursor-pointer hover:bg-muted/50" onClick={() => { setSelectedExpense(exp); setShowDetailSheet(true); }}>
                    <TableCell className="text-sm">{format(new Date(exp.expense_date), "dd MMM yyyy")}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm">{exp.title}</span>
                        {exp.attachment_url && <FileText className="h-3.5 w-3.5 text-muted-foreground" />}
                      </div>
                    </TableCell>
                    <TableCell>
                      {exp.expense_categories ? (
                        <Badge variant="secondary" className="text-xs">{exp.expense_categories.name}</Badge>
                      ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">{exp.vendor_name || "—"}</TableCell>
                    <TableCell className="text-right font-semibold">{formatMoney(Number(exp.amount))}</TableCell>
                    <TableCell><Badge variant="outline" className="text-xs">{exp.payment_mode || "Cash"}</Badge></TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-0.5">
                        <Button
                          variant="ghost" size="icon" className="h-7 w-7"
                          aria-label={`Edit ${exp.title}`}
                          onClick={(e) => { e.stopPropagation(); openEditExpense(exp); }}
                        >
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        {/* Delete already existed, but only inside the record,
                            so removing a mistyped row meant opening it first.
                            The row is named in the question, because one of
                            several rows is being removed and "Delete this
                            expense?" does not say which. It goes to Trash and
                            trash_allowed_object('expenses') is true, so the
                            wording says recoverable rather than permanent. */}
                        <Button
                          variant="ghost" size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          aria-label={`Delete ${exp.title}`}
                          disabled={deleteExpense.isPending}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirm(`Delete "${exp.title}" (${formatMoney(Number(exp.amount))})? It moves to Trash and can be restored from there.`)) {
                              deleteExpense.mutate(exp.id);
                            }
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Category-wise breakdown */}
      {Object.keys(categoryTotals).length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium">Category Breakdown</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]).map(([cat, total]) => (
                <div key={cat} className="flex items-center justify-between">
                  <span className="text-sm">{cat}</span>
                  <div className="flex items-center gap-3">
                    <div className="w-32 h-2 bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-primary rounded-full" style={{ width: `${(total / totalExpenses) * 100}%` }} />
                    </div>
                    <span className="text-sm font-semibold w-24 text-right">{formatMoney(total)}</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Expense Detail Sheet */}
      <Sheet open={showDetailSheet} onOpenChange={setShowDetailSheet}>
        <SheetContent className="w-screen max-w-none sm:max-w-none overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{selectedExpense?.title}</SheetTitle>
            <SheetDescription>Expense details</SheetDescription>
          </SheetHeader>
          {selectedExpense && (
            <div className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-muted-foreground">Date</p>
                  <p className="font-medium">{format(new Date(selectedExpense.expense_date), "dd MMM yyyy")}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Amount</p>
                  <p className="font-bold text-lg">{formatMoney(Number(selectedExpense.amount))}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Category</p>
                  <p className="font-medium">{selectedExpense.expense_categories?.name || "Uncategorized"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Payment Mode</p>
                  <p className="font-medium">{selectedExpense.payment_mode || "Cash"}</p>
                </div>
                {selectedExpense.vendor_name && (
                  <div>
                    <p className="text-xs text-muted-foreground">Vendor</p>
                    <p className="font-medium">{selectedExpense.vendor_name}</p>
                  </div>
                )}
                {selectedExpense.reference_number && (
                  <div>
                    <p className="text-xs text-muted-foreground">Reference #</p>
                    <p className="font-medium">{selectedExpense.reference_number}</p>
                  </div>
                )}
              </div>
              {selectedExpense.description && (
                <div>
                  <p className="text-xs text-muted-foreground">Description</p>
                  <p className="text-sm">{selectedExpense.description}</p>
                </div>
              )}
              {selectedExpense.notes && (
                <div>
                  <p className="text-xs text-muted-foreground">Notes</p>
                  <p className="text-sm">{selectedExpense.notes}</p>
                </div>
              )}
              {selectedExpense.attachment_url && (
                <div>
                  <p className="text-xs text-muted-foreground mb-2">Attachment</p>
                  {selectedExpense.attachment_url.match(/\.(jpg|jpeg|png|webp|gif)$/i) ? (
                    <img src={selectedExpense.attachment_url} alt="Expense attachment" className="rounded-lg border max-h-60 object-contain" />
                  ) : (
                    <a href={selectedExpense.attachment_url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm text-primary hover:underline">
                      <Download className="h-4 w-4" /> {selectedExpense.attachment_name || "View Attachment"}
                    </a>
                  )}
                </div>
              )}
              <Separator />
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => openEditExpense(selectedExpense)}>
                  <Edit className="h-4 w-4 mr-1" /> Edit
                </Button>
                <Button variant="destructive" className="flex-1" onClick={() => { if (confirm("Delete this expense?")) deleteExpense.mutate(selectedExpense.id); }}>
                  <Trash2 className="h-4 w-4 mr-1" /> Delete
                </Button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* Add/Edit Expense Dialog */}
      <Dialog open={showExpenseDialog} onOpenChange={setShowExpenseDialog}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{isEditing ? "Edit Expense" : "Add Expense"}</DialogTitle>
            <DialogDescription>
              {isEditing ? "Update expense details" : "Enter expense details or upload a receipt to auto-fill"}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Attachment upload */}
            <div className="border-2 border-dashed rounded-lg p-4 text-center">
              {editingExpense.attachment_url ? (
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm">
                    <FileText className="h-4 w-4 text-primary" />
                    <span>{editingExpense.attachment_name || "Attachment"}</span>
                  </div>
                  <div className="flex gap-1">
                    {parsing && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
                    <Button variant="ghost" size="sm" onClick={() => setEditingExpense((prev: any) => ({ ...prev, attachment_url: "", attachment_name: "" }))}>
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ) : (
                <label className="cursor-pointer flex flex-col items-center gap-2">
                  {uploading ? (
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                  ) : (
                    <>
                      <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
                        <Sparkles className="h-5 w-5 text-primary" />
                      </div>
                      <div>
                        <p className="text-sm font-medium">Upload Receipt / Invoice</p>
                        <p className="text-xs text-muted-foreground">AI will auto-fill expense details</p>
                      </div>
                    </>
                  )}
                  <input type="file" className="hidden" accept="image/*,.pdf" onChange={handleAttachmentChange} disabled={uploading} />
                </label>
              )}
            </div>

            {parsing && (
              <div className="flex items-center gap-2 text-sm text-primary bg-primary/5 rounded-lg p-3">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Analyzing receipt with AI...</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Label>Title *</Label>
                <Input value={editingExpense.title} onChange={e => setEditingExpense((p: any) => ({ ...p, title: e.target.value }))} placeholder="Expense title" />
              </div>
              <div>
                <Label>Amount (₹) *</Label>
                <Input type="number" value={numVal(editingExpense.amount)} onChange={e => setEditingExpense((p: any) => ({ ...p, amount: e.target.value }))} />
              </div>
              <div>
                <Label>Date *</Label>
                <DateInput withCalendar value={numVal(editingExpense.expense_date)} onChange={isoDate => setEditingExpense((p: any) => ({ ...p, expense_date: isoDate }))} />
              </div>
              <div>
                <Label>Category</Label>
                <div className="flex gap-1">
                  <Select value={editingExpense.category_id || "none"} onValueChange={v => setEditingExpense((p: any) => ({ ...p, category_id: v === "none" ? "" : v }))}>
                    <SelectTrigger className="flex-1">
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No Category</SelectItem>
                      {categories.filter(c => c.is_active).map(c => (
                        <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button variant="outline" size="icon" className="shrink-0" onClick={() => setShowCategoryDialog(true)} title="New Category">
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <div>
                <Label>Payment Mode</Label>
                <Select value={editingExpense.payment_mode} onValueChange={v => setEditingExpense((p: any) => ({ ...p, payment_mode: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {paymentModes.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
                {/* The whole point of the mode: say what is in the tin, and
                    what will be left, before the expense is saved. */}
                {isPettyCash(editingExpense.payment_mode) && (
                  <div className="mt-1.5 rounded-md border bg-muted/40 px-2.5 py-2 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">In the tin now</span>
                      <span className={`tabular-nums font-medium ${petty.overdrawn ? "text-destructive" : ""}`}>
                        {formatMoney(petty.balance)}
                      </span>
                    </div>
                    {Number(editingExpense.amount) > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">After this expense</span>
                        <span
                          className={`tabular-nums font-medium ${
                            balanceAfter(petty.balance, editingExpense.amount, pettyAlreadyCounted) < 0 ? "text-destructive" : ""
                          }`}
                        >
                          {formatMoney(balanceAfter(petty.balance, editingExpense.amount, pettyAlreadyCounted))}
                        </span>
                      </div>
                    )}
                    {balanceAfter(petty.balance, editingExpense.amount, pettyAlreadyCounted) < 0 && (
                      <p className="text-destructive pt-0.5">
                        This is more than the tin holds. It will still save — record a top-up if one was missed.
                      </p>
                    )}
                  </div>
                )}
              </div>
              <div>
                <Label>Vendor</Label>
                <VendorCombobox mode="name" allowCustom value={editingExpense.vendor_name || ""} onChange={v => setEditingExpense((p: any) => ({ ...p, vendor_name: v }))} placeholder="Select or type a vendor..." />
              </div>
              <div>
                <Label>Reference #</Label>
                <Input value={editingExpense.reference_number} onChange={e => setEditingExpense((p: any) => ({ ...p, reference_number: e.target.value }))} placeholder="Invoice/Bill no." />
              </div>
              {/* Description was removed from this form: it and Notes asked for
                  the same thing twice. The column stays, and the descriptions
                  already written are still shown on the expense record - this
                  stops new ones being created, it does not delete old ones. */}
              <div className="col-span-2">
                <Label>Notes</Label>
                <Textarea value={editingExpense.notes} onChange={e => setEditingExpense((p: any) => ({ ...p, notes: e.target.value }))} rows={3} placeholder="Anything worth remembering about this expense" />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowExpenseDialog(false)}>Cancel</Button>
            <Button onClick={() => saveExpense.mutate(editingExpense)} disabled={!editingExpense.title || !editingExpense.amount || saveExpense.isPending}>
              {saveExpense.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
              {isEditing ? "Update" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Petty Cash Top-up Dialog */}
      <Dialog open={showPettyDialog} onOpenChange={setShowPettyDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Top up petty cash</DialogTitle>
            <DialogDescription>Money put into the tin. Expenses paid "{PETTY_CASH_MODE}" come out of it.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="petty-amount">Amount (₹) *</Label>
                <Input
                  id="petty-amount" inputMode="decimal" className="tabular-nums" placeholder="0"
                  value={pettyTopup.amount}
                  onChange={(e) => setPettyTopup((t) => ({ ...t, amount: e.target.value }))}
                />
              </div>
              <div>
                <Label htmlFor="petty-date">Date</Label>
                <Input
                  id="petty-date" type="date" value={pettyTopup.topup_date}
                  onChange={(e) => setPettyTopup((t) => ({ ...t, topup_date: e.target.value }))}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="petty-note">Note</Label>
              <Input
                id="petty-note" placeholder="Who put it in, or where it came from"
                value={pettyTopup.note}
                onChange={(e) => setPettyTopup((t) => ({ ...t, note: e.target.value }))}
              />
            </div>
            <div className="rounded-md border bg-muted/40 px-2.5 py-2 text-xs flex items-center justify-between">
              <span className="text-muted-foreground">In the tin after this</span>
              <span className="tabular-nums font-medium">
                {formatMoney(petty.balance + (Number(pettyTopup.amount) > 0 ? Number(pettyTopup.amount) : 0))}
              </span>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowPettyDialog(false)}>Cancel</Button>
            <Button onClick={() => addPettyTopup.mutate()} disabled={addPettyTopup.isPending || !(Number(pettyTopup.amount) > 0)}>
              {addPettyTopup.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
              Add top-up
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Set Budgets Dialog */}
      <Dialog open={showBudgetDialog} onOpenChange={setShowBudgetDialog}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Budgets for {format(new Date(filterMonth + "-01"), "MMMM yyyy")}</DialogTitle>
            <DialogDescription>
              What each head is meant to come in under this month. Leave a box empty for no budget.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {categories.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-3">
                <Label htmlFor={`budget-${c.id}`} className="text-sm font-normal truncate">{c.name}</Label>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-sm text-muted-foreground">₹</span>
                  <Input
                    id={`budget-${c.id}`}
                    className="w-32 tabular-nums"
                    inputMode="decimal"
                    placeholder="0"
                    value={budgetDraft[c.id] ?? ""}
                    onChange={(e) => setBudgetDraft((d) => ({ ...d, [c.id]: e.target.value }))}
                  />
                </div>
              </div>
            ))}
            {categories.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">
                Create a category first, then it can be given a budget.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowBudgetDialog(false)}>Cancel</Button>
            <Button onClick={() => saveBudgets.mutate()} disabled={saveBudgets.isPending || categories.length === 0}>
              {saveBudgets.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
              Save budgets
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Category Management Dialog */}
      <Dialog open={showCategoryDialog} onOpenChange={setShowCategoryDialog}>
        <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Expense Categories</DialogTitle>
            <DialogDescription>Manage expense heads / categories</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {/* Add new */}
            <div className="flex gap-2">
              <Input placeholder="New category name" value={newCategory.name} onChange={e => setNewCategory(p => ({ ...p, name: e.target.value }))} className="flex-1" />
              <Button size="sm" disabled={!newCategory.name.trim() || createCategory.isPending} onClick={() => createCategory.mutate(newCategory)}>
                {createCategory.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              </Button>
            </div>
            {/* List */}
            <div className="space-y-1 max-h-60 overflow-y-auto">
              {categories.map(c => (
                <div key={c.id} className="flex items-center justify-between p-2 rounded-lg hover:bg-muted/50">
                  <div className="flex items-center gap-2">
                    <Badge variant={c.is_active ? "default" : "secondary"} className="text-xs">{c.name}</Badge>
                    {c.description && <span className="text-xs text-muted-foreground">{c.description}</span>}
                  </div>
                  <Badge variant="outline" className="text-xs">{c.is_active ? "Active" : "Inactive"}</Badge>
                </div>
              ))}
              {categories.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-4">No categories yet. Create one above.</p>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Expenses;
