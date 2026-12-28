// Asks for the numbers on a staff member's start page. Only the areas their role reaches and the parts the business has are asked for. Each area answers on its own: one that fails does not take the others with it.
import type { SupabaseClient } from "@supabase/supabase-js";
import { ownerBookingGateway } from "./bookingConfig";
import { readOrderNumbers, readStoreNumbers, startOfToday } from "./orderPages";
import type { StaffAccess } from "./staffAccess";
import { bookingSection, leadSection, orderSection, productSection, requestSection, type StaffSection } from "./staffHome";

export type StaffHomeAnswer = { sections: StaffSection[]; missing: string[] };

export async function readStaffHome(client: SupabaseClient, access: StaffAccess): Promise<StaffHomeAnswer> {
  const now = Date.now();
  const ask = async (question: PromiseLike<{ data: unknown; error: unknown }>) => { const { data, error } = await question; if (error) throw error; return data; };
  const jobs: { name: string; run: () => Promise<StaffSection> }[] = [];
  if (access.parts.booking && access.areas.bookings && ownerBookingGateway) {
    const gateway = ownerBookingGateway;
    jobs.push({ name: "appointments", run: async () => {
      const setup = await gateway.load();
      if (!setup.available || !setup.hasWorkspace) return { tiles: [], tasks: [] };
      const [requests, appointments] = await Promise.all([gateway.listRequests(""), gateway.appointments?.listAppointments(new Date(now - 86_400_000).toISOString(), new Date(now + 91 * 86_400_000).toISOString()) ?? []]);
      return bookingSection(appointments, requests, setup.timezone || "America/Los_Angeles", now);
    } });
  }
  if (access.parts.store && access.areas.orders) {
    jobs.push({ name: "orders", run: async () => { const { numbers, error } = await readOrderNumbers(client, startOfToday(new Date(now))); if (!numbers) throw error; return orderSection(numbers, access, now); } });
    jobs.push({ name: "customer requests", run: async () => requestSection(await ask(client.rpc("list_my_commerce_customer_requests")), now) });
  }
  if (access.parts.website && access.areas.leads) jobs.push({ name: "leads", run: async () => leadSection(await ask(client.rpc("current_client_leads_page", { target_view: "new", page_limit: 100, page_offset: 0 })), now) });
  if (access.parts.store && access.areas.products) jobs.push({ name: "products", run: async () => productSection(await ask(readStoreNumbers(client))) });
  const answers = await Promise.allSettled(jobs.map((job) => job.run()));
  return {
    sections: answers.flatMap((answer) => (answer.status === "fulfilled" ? [answer.value] : [])),
    missing: answers.flatMap((answer, index) => (answer.status === "rejected" ? [jobs[index].name] : [])),
  };
}
