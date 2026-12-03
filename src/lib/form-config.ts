export type FormQuestionType =
  "text" | "textarea" | "number" | "email" | "tel" | "checkbox_group" | "radio_group";

export type FormSection = "profile" | "strategy";

export type FormQuestionConfig = {
  id: string;
  label: string;
  type: FormQuestionType;
  placeholder: string;
  required: boolean;
  enabled: boolean;
  options: string[];
  builtin: boolean;
  section: FormSection;
  width: "half" | "full";
};

export type FormTemplateConfig = {
  form_title: string;
  form_subtitle: string;
  submit_button_label: string;
  questions: FormQuestionConfig[];
};

export const BUILTIN_CLIENT_FIELD_IDS = new Set([
  "name",
  "designation",
  "phone",
  "email",
  "communication_channel",
  "purpose",
  "target_90_days",
  "approval_hours",
  "not_approved_action",
  "posting_method",
  "inspired_creators",
  "target_audience",
  "deliverables",
]);

export const DEFAULT_FORM_CONFIG: FormTemplateConfig = {
  form_title: "Tell us about your brand",
  form_subtitle: "Your goals, audience, and working preferences.",
  submit_button_label: "Submit details & continue to payment",
  questions: [
    {
      id: "name",
      label: "Name",
      type: "text",
      placeholder: "",
      required: true,
      enabled: true,
      options: [],
      builtin: true,
      section: "profile",
      width: "half",
    },
    {
      id: "designation",
      label: "Designation",
      type: "text",
      placeholder: "Founder, CEO, Coach…",
      required: false,
      enabled: true,
      options: [],
      builtin: true,
      section: "profile",
      width: "half",
    },
    {
      id: "phone",
      label: "Personal number",
      type: "tel",
      placeholder: "",
      required: false,
      enabled: true,
      options: [],
      builtin: true,
      section: "profile",
      width: "half",
    },
    {
      id: "email",
      label: "Personal email",
      type: "email",
      placeholder: "",
      required: false,
      enabled: true,
      options: [],
      builtin: true,
      section: "profile",
      width: "half",
    },
    {
      id: "communication_channel",
      label: "Primary communication channel",
      type: "text",
      placeholder: "WhatsApp, email, Instagram DM…",
      required: false,
      enabled: true,
      options: [],
      builtin: true,
      section: "profile",
      width: "full",
    },
    {
      id: "purpose",
      label: "What is the purpose of your personal brand?",
      type: "checkbox_group",
      placeholder: "",
      required: false,
      enabled: true,
      options: ["Authority", "Leads", "Hiring", "Fundraising", "Investment", "Talent"],
      builtin: true,
      section: "strategy",
      width: "full",
    },
    {
      id: "target_90_days",
      label: "What exact result do you want in the next 90 days?",
      type: "textarea",
      placeholder: "Views, followers, leads, impressions, or another clear goal…",
      required: false,
      enabled: true,
      options: [],
      builtin: true,
      section: "strategy",
      width: "full",
    },
    {
      id: "approval_hours",
      label: "How many hours do you need to approve content?",
      type: "number",
      placeholder: "e.g. 24",
      required: false,
      enabled: true,
      options: [],
      builtin: true,
      section: "strategy",
      width: "half",
    },
    {
      id: "not_approved_action",
      label: "If content is not approved in time, what should we do?",
      type: "textarea",
      placeholder: "",
      required: false,
      enabled: true,
      options: [],
      builtin: true,
      section: "strategy",
      width: "full",
    },
    {
      id: "posting_method",
      label: "Who should post the content?",
      type: "radio_group",
      placeholder: "",
      required: false,
      enabled: true,
      options: ["I will post", "You post for me"],
      builtin: true,
      section: "strategy",
      width: "full",
    },
    {
      id: "inspired_creators",
      label: "Name up to 5 creators or founders who inspire you",
      type: "textarea",
      placeholder: "One name per line",
      required: false,
      enabled: true,
      options: [],
      builtin: true,
      section: "strategy",
      width: "full",
    },
    {
      id: "target_audience",
      label: "Who is your ideal audience?",
      type: "textarea",
      placeholder: "The people you want to reach (your ideal customer profile)…",
      required: false,
      enabled: true,
      options: [],
      builtin: true,
      section: "strategy",
      width: "full",
    },
    {
      id: "deliverables",
      label: "Expected deliverables (optional)",
      type: "textarea",
      placeholder: "Leave blank if you want us to take care of everything.",
      required: false,
      enabled: true,
      options: [],
      builtin: true,
      section: "strategy",
      width: "full",
    },
  ],
};
