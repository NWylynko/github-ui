// Every example app, keyed by the name used in "/gh-ui <name>". Shown off in the README gallery.
import type { ComponentType } from "react";
import { CounterApp } from "./counter.tsx";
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

export const exampleApps: Record<string, ComponentType> = {
  counter: CounterApp,
  poll: PollApp,
  deploy: DeployDashboardApp,
  release: ReleaseChecklistApp,
  flags: FeatureFlagsApp,
  todo: TodoListApp,
  tictactoe: TicTacToeApp,
  issues: PaginatedTableApp,
  wizard: OnboardingWizardApp,
  incident: IncidentApp,
  quiz: QuizApp,
  tabs: TabsApp,
};
