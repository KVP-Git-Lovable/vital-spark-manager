import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { TrendingUp, TrendingDown, Minus, Sparkles, Lightbulb, AlertTriangle } from "lucide-react";
import type { SkinRefusal } from "@/lib/skinProgress";

export interface SkinMetric {
  name: string;
  before: number;
  after: number;
  change: "improved" | "worsened" | "unchanged";
}

export interface SkinAnalysis {
  overallImprovement: number;
  summary: string;
  metrics: SkinMetric[];
  details: string;
  recommendations: string[];
}

/**
 * No score, and why.
 *
 * Two different situations, and the difference matters more than it looks.
 *
 * "pair" - the AI looked at the photographs and would not vouch for them. A
 * clinician's two photos are frequently different areas or views, and a
 * percentage computed across those is a made-up number in a patient's record,
 * not a weak one. Here "pick two photos of the same area" is the right advice.
 *
 * "service" - the AI never answered the question, because the analysis service
 * is out of date. The photographs may be perfect. This card used to say the
 * same thing in both cases, and for four days it sent the clinic hunting for a
 * fault in photographs that had nothing wrong with them.
 */
export function SkinNotComparable({
  reason, kind = "pair",
}: { reason: string; kind?: SkinRefusal }) {
  const service = kind === "service";
  return (
    <Card className="p-4 border-amber-500/30 bg-amber-500/5 animate-in fade-in slide-in-from-bottom-2 duration-500">
      <div className="flex items-center gap-3 mb-1.5">
        <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-500" />
        <h4 className="font-display font-semibold text-sm">
          {service ? "Photo comparison is unavailable" : "These two photos cannot be compared"}
        </h4>
      </div>
      <p className="text-sm text-foreground/80">{reason}</p>
      <p className="text-xs text-muted-foreground mt-2">
        {service
          ? "There is nothing wrong with these photos. The skin-analysis service needs updating before comparison can run again."
          : "Pick two photos of the same area, taken from the same angle, and try again."}
      </p>
    </Card>
  );
}

interface SkinAnalysisResultsProps {
  analysis: SkinAnalysis;
}

function ChangeIcon({ change }: { change: string }) {
  if (change === "improved") return <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />;
  if (change === "worsened") return <TrendingDown className="h-3.5 w-3.5 text-red-500" />;
  return <Minus className="h-3.5 w-3.5 text-muted-foreground" />;
}

function changeBadgeVariant(change: string) {
  if (change === "improved") return "default" as const;
  if (change === "worsened") return "destructive" as const;
  return "secondary" as const;
}

export function SkinAnalysisResults({ analysis }: SkinAnalysisResultsProps) {
  const raw = Number(analysis.overallImprovement);
  const score = Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0;

  return (
    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-500">
      {/* Overall Score */}
      <Card className="p-4 bg-gradient-to-br from-primary/5 to-primary/10 border-primary/20">
        <div className="flex items-center gap-3 mb-2">
          <Sparkles className="h-5 w-5 text-primary" />
          <h4 className="font-display font-semibold text-sm">AI Skin Analysis</h4>
        </div>
        <div className="flex items-center gap-4 mb-3">
          {/* Clamped. This used to print whatever the model emitted straight
              into the figure and the bar, so a reply of 160 read as "160%"
              with the bar run off its end. */}
          <div className="text-3xl font-bold text-primary">{score}%</div>
          <div className="flex-1">
            <p className="text-xs text-muted-foreground mb-1">Overall Improvement</p>
            <Progress value={score} className="h-2" />
          </div>
        </div>
        <p className="text-sm text-foreground/80">{analysis.summary}</p>
      </Card>

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 gap-2">
        {analysis.metrics.map((metric) => (
          <Card key={metric.name} className="p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium truncate">{metric.name}</span>
              <Badge variant={changeBadgeVariant(metric.change)} className="text-[9px] gap-1 px-1.5">
                <ChangeIcon change={metric.change} />
                {metric.change}
              </Badge>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{metric.before}/10</span>
              <span>→</span>
              <span className="font-semibold text-foreground">{metric.after}/10</span>
            </div>
          </Card>
        ))}
      </div>

      {/* Details */}
      <Card className="p-4">
        <p className="text-xs text-muted-foreground leading-relaxed">{analysis.details}</p>
      </Card>

      {/* Recommendations */}
      {analysis.recommendations?.length > 0 && (
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <Lightbulb className="h-4 w-4 text-amber-500" />
            <h4 className="text-xs font-semibold">Recommendations</h4>
          </div>
          <ul className="space-y-1.5">
            {analysis.recommendations.map((rec, i) => (
              <li key={i} className="text-xs text-muted-foreground flex gap-2">
                <span className="text-primary font-bold">•</span>
                {rec}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
