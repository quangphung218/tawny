import type { Template } from '../../data/types';

/* English built-in document templates for "Write document" (src/docs/templates.ts). Kept apart from the note templates in
   state.templates so the Note templates grid does not change. Ids match ../vi/doc-templates.ts. */
export const enDocTemplates: Template[] = [
  { id: 'doc-minutes', name: 'Meeting minutes', desc: 'Formal record of what was discussed and agreed', builtin: true,
    sections: ['Purpose', 'Attendees', 'Discussion', 'Decisions', 'Action items', 'Next meeting'],
    guide: { Purpose: 'One or two sentences on why the meeting was held.', Attendees: 'A list of the people who took part, one per line.', Discussion: 'One bullet per topic, what was said and by whom.', Decisions: 'One bullet per decision: what was decided, who decided, why.', 'Action items': 'One checkbox line per task: "- [ ] task (owner, due date)".', 'Next meeting': 'Date, time and topic of the next meeting if mentioned.' },
    style: 'Neutral, past tense, third person. Short sentences. No opinions.' },
  { id: 'doc-prd', name: 'Short spec / PRD', desc: 'Problem, goals and scope of a feature', builtin: true,
    sections: ['Problem', 'Goals', 'Non-goals', 'Users and use cases', 'Requirements', 'Open questions'],
    guide: { Problem: 'What is wrong today and who it hurts, in 2–4 sentences.', Goals: 'Measurable outcomes, one bullet each.', 'Non-goals': 'What is explicitly out of scope, one bullet each.', 'Users and use cases': 'Who uses it and what they do, one bullet per use case.', Requirements: 'Numbered list of functional requirements, each testable.', 'Open questions': 'Questions still to answer, with who should answer.' },
    style: 'Precise and concrete, present tense. Prefer numbers to adjectives.' },
  { id: 'doc-adr', name: 'Decision record (ADR)', desc: 'One decision, its context and consequences', builtin: true,
    sections: ['Context', 'Options considered', 'Decision', 'Consequences', 'Status'],
    guide: { Context: 'The forces and constraints that led to the decision.', 'Options considered': 'One bullet per option with its main pro and con.', Decision: 'The option chosen and the main reason, starting with "We will".', Consequences: 'What becomes easier and what becomes harder.', Status: 'Proposed, accepted, rejected or superseded, as said in the meeting.' },
    style: 'Factual, active voice. Keep each section under 120 words.' },
  { id: 'doc-weekly', name: 'Weekly report', desc: 'Progress, risks and plan for next week', builtin: true,
    sections: ['Highlights', 'Progress', 'Risks and blockers', 'Plan for next week'],
    guide: { Highlights: 'Two or three most important results of the week.', Progress: 'One bullet per workstream with its status.', 'Risks and blockers': 'One bullet per risk: impact and who is handling it.', 'Plan for next week': 'One bullet per planned task with owner.' },
    style: 'Brief, scannable bullets. Past tense for progress, future for plans.' },
  { id: 'doc-interview', name: 'Interview notes', desc: 'Structured candidate assessment', builtin: true,
    sections: ['Candidate background', 'Technical skills', 'Collaboration and attitude', 'Candidate questions', 'Recommendation'],
    guide: { 'Candidate background': 'Relevant experience the candidate described.', 'Technical skills': 'Evidence for and against each skill discussed.', 'Collaboration and attitude': 'Observed behaviour, with examples from the conversation.', 'Candidate questions': 'Questions the candidate asked.', Recommendation: 'Hire / no hire / unsure as stated by the interviewer, with reasons. Do not decide yourself.' },
    style: 'Evidence-based and fair. Quote the candidate where it helps.' },
];
