export const PERMISSIONS = {
  "dashboard.view": {
    module: "Dashboard",
    description: "View the home dashboard",
  },
  "users.read": {
    module: "Administration",
    description: "View user accounts",
  },
  "users.create": {
    module: "Administration",
    description: "Create user accounts",
  },
  "users.update": {
    module: "Administration",
    description: "Update user accounts and role assignments",
  },
  "users.deactivate": {
    module: "Administration",
    description: "Deactivate or reactivate user accounts",
  },
  "departments.read": {
    module: "Organisation",
    description: "View departments",
  },
  "departments.manage": {
    module: "Organisation",
    description: "Create and update departments",
  },
  "locations.read": {
    module: "Organisation",
    description: "View locations",
  },
  "locations.manage": {
    module: "Organisation",
    description: "Create and update locations",
  },
  "roles.read": {
    module: "Administration",
    description: "View roles and their permissions",
  },
  "roles.manage": {
    module: "Administration",
    description: "Create roles and edit permission grants",
  },
  "audit.read": {
    module: "Administration",
    description: "View the system audit log",
  },
  "settings.manage": {
    module: "Administration",
    description: "Manage organisation and sign-in settings",
  },
  "tickets.read": {
    module: "Helpdesk",
    description: "View all organisation tickets",
  },
  "tickets.read_own": {
    module: "Helpdesk",
    description: "View tickets you requested",
  },
  "tickets.read_department": {
    module: "Helpdesk",
    description: "View tickets for your department tree",
  },
  "tickets.read_queue": {
    module: "Helpdesk",
    description: "View assigned tickets and the unassigned technician queue",
  },
  "tickets.create": {
    module: "Helpdesk",
    description: "Create helpdesk tickets",
  },
  "tickets.update": {
    module: "Helpdesk",
    description: "Update ticket details while working an incident",
  },
  "tickets.assign": {
    module: "Helpdesk",
    description: "Assign or reassign technicians",
  },
  "tickets.change_priority": {
    module: "Helpdesk",
    description: "Override ticket priority with a justification",
  },
  "tickets.change_status": {
    module: "Helpdesk",
    description: "Move a ticket through the workflow",
  },
  "tickets.comment": {
    module: "Helpdesk",
    description: "Add public comments on tickets you can access",
  },
  "tickets.internal_note": {
    module: "Helpdesk",
    description: "Add and read internal technical notes",
  },
  "tickets.resolve": {
    module: "Helpdesk",
    description: "Mark tickets as resolved with a resolution",
  },
  "tickets.close": {
    module: "Helpdesk",
    description: "Close resolved tickets",
  },
  "tickets.reopen": {
    module: "Helpdesk",
    description: "Reopen a resolved or closed ticket with a reason",
  },
  "tickets.cancel": {
    module: "Helpdesk",
    description: "Cancel a ticket with a reason",
  },
  "tickets.export": {
    module: "Helpdesk",
    description: "Export ticket lists you are authorised to view",
  },
  "ticket_categories.manage": {
    module: "Helpdesk",
    description: "Manage incident categories and subcategories",
  },
  "knowledge.read_published": {
    module: "Knowledge",
    description: "Search and read published knowledge articles",
  },
  "knowledge.read": {
    module: "Knowledge",
    description: "Read knowledge articles in any workflow status",
  },
  "knowledge.create": {
    module: "Knowledge",
    description: "Create knowledge article drafts",
  },
  "knowledge.update": {
    module: "Knowledge",
    description: "Edit knowledge articles and manage versions",
  },
  "knowledge.submit_review": {
    module: "Knowledge",
    description: "Submit knowledge articles for review",
  },
  "knowledge.approve": {
    module: "Knowledge",
    description: "Approve or reject knowledge articles",
  },
  "knowledge.publish": {
    module: "Knowledge",
    description: "Publish approved knowledge articles",
  },
  "knowledge.archive": {
    module: "Knowledge",
    description: "Archive and restore knowledge articles",
  },
  "knowledge.categories.manage": {
    module: "Knowledge",
    description: "Manage knowledge categories and tags",
  },
  "knowledge.feedback": {
    module: "Knowledge",
    description: "Submit helpfulness feedback on published articles",
  },
  "ai.use": {
    module: "AI",
    description: "Use the AI IT Assistant with your own conversations",
  },
  "ai.configure": {
    module: "AI",
    description: "Configure AI providers and models",
  },
  "ai.analytics": {
    module: "AI",
    description: "View authorised AI usage and feedback analytics",
  },
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as PermissionKey[];

export const LOCKED_SYSTEM_ADMIN_PERMISSIONS = [
  "dashboard.view",
  "users.read",
  "users.update",
  "users.deactivate",
  "roles.read",
  "roles.manage",
  "settings.manage",
  "audit.read",
] as const satisfies readonly PermissionKey[];

const KNOWLEDGE_MANAGER_PERMISSIONS = [
  "knowledge.read_published",
  "knowledge.read",
  "knowledge.create",
  "knowledge.update",
  "knowledge.submit_review",
  "knowledge.approve",
  "knowledge.publish",
  "knowledge.archive",
  "knowledge.categories.manage",
  "knowledge.feedback",
] as const satisfies readonly PermissionKey[];

const KNOWLEDGE_READER_PERMISSIONS = [
  "knowledge.read_published",
  "knowledge.feedback",
] as const satisfies readonly PermissionKey[];

const HELPDESK_MANAGER_PERMISSIONS = [
  "dashboard.view",
  "departments.read",
  "locations.read",
  "tickets.read",
  "tickets.read_queue",
  "tickets.create",
  "tickets.update",
  "tickets.assign",
  "tickets.change_priority",
  "tickets.change_status",
  "tickets.comment",
  "tickets.internal_note",
  "tickets.resolve",
  "tickets.close",
  "tickets.reopen",
  "tickets.cancel",
  "tickets.export",
  ...KNOWLEDGE_MANAGER_PERMISSIONS,
  "ai.use",
  "ai.analytics",
] as const satisfies readonly PermissionKey[];

const HELPDESK_TECHNICIAN_PERMISSIONS = [
  "dashboard.view",
  "departments.read",
  "locations.read",
  "tickets.read_own",
  "tickets.read_queue",
  "tickets.create",
  "tickets.update",
  "tickets.change_status",
  "tickets.comment",
  "tickets.internal_note",
  "tickets.resolve",
  "tickets.reopen",
  ...KNOWLEDGE_READER_PERMISSIONS,
  "ai.use",
] as const satisfies readonly PermissionKey[];

export const ROLE_TEMPLATES = {
  SYSTEM_ADMIN: {
    name: "System Administrator",
    description:
      "Manages accounts, organisation structure, roles, settings, the audit log, helpdesk, knowledge base, and AI configuration.",
    permissions: ALL_PERMISSIONS,
  },
  IT_MANAGER: {
    name: "IT Manager",
    description:
      "Supervises organisation-wide incidents, assigns technicians, administers knowledge content, and views AI analytics.",
    permissions: [...HELPDESK_MANAGER_PERMISSIONS],
  },
  TECHNICIAN: {
    name: "IT Technician",
    description:
      "Works assigned and unassigned helpdesk tickets, reads published knowledge, and uses the AI assistant. Does not manage knowledge content.",
    permissions: [...HELPDESK_TECHNICIAN_PERMISSIONS],
  },
  EMPLOYEE: {
    name: "Employee",
    description: "Creates tickets, reads published knowledge, and uses the AI assistant.",
    permissions: [
      "dashboard.view",
      "tickets.create",
      "tickets.read_own",
      "tickets.comment",
      "tickets.reopen",
      ...KNOWLEDGE_READER_PERMISSIONS,
      "ai.use",
    ],
  },
  DEPARTMENT_HEAD: {
    name: "Department Head",
    description:
      "Views their department tree and incidents, reads published knowledge, and uses the AI assistant.",
    permissions: [
      "dashboard.view",
      "departments.read",
      "locations.read",
      "tickets.read_department",
      "tickets.create",
      "tickets.read_own",
      "tickets.comment",
      "tickets.reopen",
      ...KNOWLEDGE_READER_PERMISSIONS,
      "ai.use",
    ],
  },
} as const;

export type RoleKey = keyof typeof ROLE_TEMPLATES;

export function hasPermission(permissions: readonly string[], required: string) {
  return permissions.includes(required);
}
