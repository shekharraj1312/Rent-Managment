import type { BillingPeriod, FirstPeriodRule } from "@/lib/billing";

export type TenancyFormValues = {
  unitId: string;
  renterMode: "existing" | "new";
  renterId: string;
  newRenterName: string;
  newRenterPhone: string;
  newRenterEmail: string;
  startDate: string;
  endDate: string;
  billingStartsOn: string;
  rent: string;
  maintenanceCharge: string;
  deposit: string;
  billingPeriod: BillingPeriod;
  firstPeriodRule: FirstPeriodRule;
  dueDay: string;
  graceDays: string;
  noticePeriodDays: string;
  escalationPercent: string;
  escalationEveryMonths: string;
  maintenanceArrangement: string;
  agreementReference: string;
  notes: string;
};

export const emptyTenancyValues = (defaults: Partial<TenancyFormValues> = {}): TenancyFormValues => ({
  unitId: "",
  renterMode: "new",
  renterId: "",
  newRenterName: "",
  newRenterPhone: "",
  newRenterEmail: "",
  startDate: "",
  endDate: "",
  billingStartsOn: "",
  rent: "",
  maintenanceCharge: "",
  deposit: "",
  billingPeriod: "calendar_month",
  firstPeriodRule: "prorate",
  dueDay: "5",
  graceDays: "3",
  noticePeriodDays: "30",
  escalationPercent: "",
  escalationEveryMonths: "",
  maintenanceArrangement: "",
  agreementReference: "",
  notes: "",
  ...defaults,
});
