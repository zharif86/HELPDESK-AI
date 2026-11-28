/** Seed catalogue for Phase 3A. Codes are stable keys for upserts. */
export const KNOWLEDGE_CATEGORY_SEED: Array<{
  code: string;
  name: string;
  description?: string;
  sortOrder: number;
}> = [
  { code: "HARDWARE", name: "Hardware", description: "Physical devices and peripherals.", sortOrder: 10 },
  {
    code: "DESKTOP_LAPTOP",
    name: "Desktop and Laptop",
    description: "Workstation and portable computers.",
    sortOrder: 20,
  },
  { code: "WINDOWS", name: "Windows", description: "Windows operating system issues.", sortOrder: 30 },
  {
    code: "NETWORK_LAN",
    name: "Network and LAN",
    description: "Wired network connectivity.",
    sortOrder: 40,
  },
  { code: "WIFI", name: "Wi-Fi", description: "Wireless connectivity.", sortOrder: 50 },
  { code: "PRINTER", name: "Printer", description: "Printing devices and queues.", sortOrder: 60 },
  { code: "EMAIL", name: "Email", description: "Email clients and mail flow.", sortOrder: 70 },
  {
    code: "MICROSOFT_365",
    name: "Microsoft 365",
    description: "Microsoft 365 apps and services.",
    sortOrder: 80,
  },
  { code: "SOFTWARE", name: "Software", description: "Application installation and configuration.", sortOrder: 90 },
  {
    code: "CYBERSECURITY",
    name: "Cybersecurity",
    description: "Endpoint protection and security incidents.",
    sortOrder: 100,
  },
  { code: "SERVER", name: "Server", description: "Shared servers and infrastructure services.", sortOrder: 110 },
  {
    code: "ACCOUNT_ACCESS",
    name: "Account and Access",
    description: "Accounts, passwords, and directory access.",
    sortOrder: 120,
  },
  {
    code: "OTHER_IT",
    name: "Other IT Services",
    description: "Issues that do not fit another category.",
    sortOrder: 130,
  },
];
