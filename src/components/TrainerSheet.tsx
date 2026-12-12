"use client";

import { GroupMenu } from "@/components/GroupMenu";
import { SessionFigures } from "@/components/TimerPanel";
import { StatusToggles } from "@/components/StatusToggles";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { SEED } from "@/lib/state";
import {
  casesPerMinute,
  groupKey,
  MAX_SECONDS,
  MIN_SECONDS,
  secondsFor,
  TURN_NAMES,
  type TrainerSettings,
} from "@/lib/trainer";
import { SETS, type CaseSet } from "@/lib/types";

const GROUPS = [...new Set(SEED.map(groupKey))];

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: TrainerSettings;
  onChange: (s: TrainerSettings) => void;
  canWrite: boolean;
  matching: number;
  /** Cases the Review preset would pick. */
  review: string[];
  onStart: () => void;
};

/** Everything that can be set about the trainer, out of the way until asked for. */
export function TrainerSheet({
  open,
  onOpenChange,
  settings,
  onChange,
  canWrite,
  matching,
  review,
  onStart,
}: Props) {
  const set = (patch: Partial<TrainerSettings>) => onChange({ ...settings, ...patch });
  const sets =
    settings.sets.length === SETS.length
      ? "all"
      : settings.sets.length === 2 && !settings.sets.includes("F2L")
        ? "both"
        : (settings.sets[0] ?? "");
  const toggle = (label: string, on: boolean, change: (on: boolean) => void) => (
    <label key={label} className="flex min-h-7 items-center justify-between gap-4">
      <span className="text-[0.8rem]">{label}</span>
      <Switch checked={on} onCheckedChange={change} aria-label={label} />
    </label>
  );
  const timing = settings.timer && canWrite;
  // Times each case by itself when not automatic and without the solve timer.
  const timeNext = !timing && canWrite && settings.mode === "manual" && settings.timeNext;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-2xl!">
        <SheetHeader className="py-3">
          <SheetTitle>Trainer settings</SheetTitle>
          <SheetDescription data-testid="matching">
            {`${matching} ${matching === 1 ? "case matches" : "cases match"}`}
          </SheetDescription>
        </SheetHeader>

        <div className="grid gap-x-8 gap-y-3 px-4 sm:grid-cols-[minmax(0,1fr)_13rem]">
          <div className="flex flex-col gap-3">
            {settings.only.length > 0 ? (
              <Section title="Cases">
                <p className="text-muted-foreground" data-testid="only">
                  {`Practising ${settings.only.length} picked cases. The filters are off.`}
                </p>
                <Button variant="outline" className="self-start" onClick={() => set({ only: [] })}>
                  Use filters again
                </Button>
              </Section>
            ) : (
              <Section
                title="Cases"
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={review.length === 0}
                    title="Learning, plus learned but not seen for a week"
                    onClick={() => set({ only: review })}
                  >
                    {`Review (${review.length})`}
                  </Button>
                }
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Tabs
                    value={sets}
                    onValueChange={(v) => {
                      const next: CaseSet[] = v === "all" ? SETS : v === "both" ? ["OLL", "PLL"] : [v as CaseSet];
                      // Drop group picks from a set that is now off, or the pool would be empty.
                      const groups = settings.groups.filter((g) => next.some((s) => g.startsWith(s)));
                      set({ sets: next, groups });
                    }}
                  >
                    <TabsList aria-label="Set">
                      {[...SETS, "both", "all"].map((s) => (
                        <TabsTrigger key={s} value={s} className="px-3" aria-controls={undefined} title={s === "both" ? "OLL and PLL" : undefined}>
                          {s === "both" ? "LL" : s === "all" ? "All" : s}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                  <GroupMenu
                    groups={GROUPS.filter((g) => settings.sets.some((s) => g.startsWith(s)))}
                    value={settings.groups}
                    onChange={(groups) => set({ groups })}
                  />
                </div>
                <StatusToggles
                  label="Statuses"
                  value={settings.statuses}
                  onChange={(statuses) => set({ statuses })}
                />
              </Section>
            )}

            <Section title="Orientation">
              <ToggleGroup
                type="single"
                variant="outline"
                spacing={0}
                aria-label="Orientation"
                value={settings.orientation}
                onValueChange={(v) => v && set({ orientation: v as "best" | "random" })}
              >
                <ToggleGroupItem value="best" className="px-3!">
                  Best angle (your saved one)
                </ToggleGroupItem>
                <ToggleGroupItem value="random" className="px-3!">
                  Random
                </ToggleGroupItem>
              </ToggleGroup>
              {settings.orientation === "random" && (
                <ToggleGroup
                  type="multiple"
                  variant="outline"
                  size="sm"
                  spacing={1}
                  aria-label="Random turns"
                  className="flex-wrap"
                  value={settings.turns.map(String)}
                  // At least one has to stay.
                  onValueChange={(v) => v.length && set({ turns: v.map(Number).sort() })}
                >
                  {TURN_NAMES.map((name, turn) => (
                    <ToggleGroupItem key={name} value={String(turn)}>
                      {name}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}
            </Section>

            <Section title="Practice">
              <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
              {toggle("Smart practice", settings.smart, (smart) => set({ smart }))}
              {toggle("Blocked by group", settings.blocked, (blocked) => set({ blocked }))}
              {toggle("Always show alg", settings.showAlg, (showAlg) => set({ showAlg }))}
              {toggle("3D view", settings.view === "3D", (on) => set({ view: on ? "3D" : "2D" }))}
              {canWrite && toggle("Solve timer", settings.timer, (timer) => set({ timer }))}
              {timing &&
                toggle("Show time while solving", settings.showTime, (showTime) => set({ showTime }))}
              {timing &&
                toggle("Split recognition", settings.splitRecognition, (splitRecognition) =>
                  set({ splitRecognition }),
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {settings.smart
                  ? "Smart practice chooses each case, so blocking does not apply."
                  : "Mixed practice feels harder but sticks better."}
              </p>
            </Section>
          </div>

          {timing ? (
            <Section title="Session">
              <SessionFigures mode="drill" settings={settings} />
            </Section>
          ) : (
            <Section title="Pace">
              <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                {toggle("Automatic", settings.mode === "auto", (on) =>
                  set({ mode: on ? "auto" : "manual" }),
                )}
                {canWrite &&
                  settings.mode === "manual" &&
                  toggle("Time each case", settings.timeNext, (timeNext) => set({ timeNext }))}
              </div>
              {timeNext ? (
                <>
                  <p className="text-xs text-muted-foreground">
                    The clock starts when a case shows. Space or a click stops it and moves on.
                  </p>
                  <SessionFigures mode="next" settings={settings} />
                </>
              ) : (
                <>
                  <div className="flex justify-around">
                    <Pace
                      label="Seconds per case"
                      text={`${settings.seconds} s per case`}
                      min={MIN_SECONDS}
                      max={MAX_SECONDS}
                      step={0.5}
                      value={settings.seconds}
                      onChange={(seconds) => set({ seconds, mode: "auto" })}
                    />
                    <Pace
                      label="Cases per 60 seconds"
                      text={`${casesPerMinute(settings.seconds)} cases per 60 s`}
                      min={60 / MAX_SECONDS}
                      max={60 / MIN_SECONDS}
                      step={1}
                      value={casesPerMinute(settings.seconds)}
                      onChange={(n) => set({ seconds: secondsFor(n), mode: "auto" })}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {settings.mode === "auto"
                      ? "Cases change by themselves after you start."
                      : "Press space or click the cube for the next case."}
                  </p>
                </>
              )}
            </Section>
          )}
        </div>

        <SheetFooter className="py-3">
          <Button size="lg" disabled={matching === 0} onClick={onStart}>
            Start
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Pace({
  label,
  text,
  value,
  onChange,
  ...range
}: {
  label: string;
  text: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex w-20 flex-col items-center gap-2">
      <div className="h-48">
        <Slider
          orientation="vertical"
          thumbLabel={label}
          {...range}
          value={[value]}
          onValueChange={([n]) => onChange(n)}
        />
      </div>
      <span className="text-center text-xs tabular-nums">{text}</span>
    </div>
  );
}
