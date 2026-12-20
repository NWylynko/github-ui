// Every example component, keyed by its tag name: `<Counter />` in a post mounts CounterApp. Shown off in the
// README gallery.
import type { GithubUiComponent } from "../src/index.ts";
import { CounterApp } from "./counter.tsx";
import { DeploymentTableApp } from "./deploymentTable.tsx";
import { PollApp } from "./poll.tsx";
import { DeployDashboardApp } from "./deployDashboard.tsx";
import { ReleaseChecklistApp } from "./releaseChecklist.tsx";
import { FeatureFlagsApp } from "./featureFlags.tsx";
import { TodoListApp } from "./todoList.tsx";
import { TicTacToeApp } from "./ticTacToe.tsx";
import { PaginatedTableApp } from "./paginatedTable.tsx";
import { OnboardingWizardApp } from "./onboardingWizard.tsx";
import { IncidentApp } from "./incident.tsx";
import { QuizApp } from "./quiz.tsx";
import { TabsApp } from "./tabs.tsx";
import { ShadcnReleaseApp } from "./shadcnRelease.tsx";
import { ShadcnAnalyticsApp } from "./shadcnAnalytics.tsx";
import { ShadcnPlayerApp } from "./shadcnPlayer.tsx";

export const exampleComponents: Record<string, GithubUiComponent> = {
  Counter: CounterApp,
  DeploymentTable: {
    component: DeploymentTableApp,
    props: { service: "string", env: "string", limit: "number" },
  },
  // Anyone can add a poll; everything else needs write access to the repo (the default).
  Poll: { component: PollApp, allow: "anyone" },
  DeployDashboard: DeployDashboardApp,
  ReleaseChecklist: ReleaseChecklistApp,
  FeatureFlags: FeatureFlagsApp,
  TodoList: TodoListApp,
  TicTacToe: TicTacToeApp,
  PaginatedTable: PaginatedTableApp,
  OnboardingWizard: OnboardingWizardApp,
  Incident: IncidentApp,
  Quiz: QuizApp,
  Tabs: TabsApp,
  // A React UI library + Tailwind via <Rendered> (needs renderedImages on the server)
  ReleaseRollout: ShadcnReleaseApp,
  AnalyticsDashboard: ShadcnAnalyticsApp,
  MusicPlayer: ShadcnPlayerApp,
};

/** What someone writes to use an example, where it's more than just `<Name />` (used by the preview and README). */
export const examplePosts: Record<string, string> = {
  DeploymentTable: 'Shipping v1.9.0 today. Current state:\n\n<DeploymentTable service="api-gateway" />',
};
