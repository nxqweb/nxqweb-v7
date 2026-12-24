// What a client typed, made fit for the build-plan task: shared by the planner, the setup form, the preview and the AI Desk.
declare module "*/plan-input.mjs" {
  type TaskInput = {
    business_name: string; business_type: string; service_area: string; services: string[]; goals: string; desired_style: string; approved_pages: string[]; product_tier_key: string;
  };
  export const MAX_PLAN_SERVICES: number;
  export function clipWords(value: unknown, max: number): string;
  export function cleanServices(items: unknown): string[];
  export function planTaskInput(input: TaskInput): TaskInput;
}
