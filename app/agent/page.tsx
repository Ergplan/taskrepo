import { requireUser } from '../../lib/auth';
import { agentOn } from '../../lib/agent';
import { NONE, shelfOf } from '../../lib/board';
import { dueState, getState } from '../../lib/data';
import type { Query } from '../ui';
import { Agent, type Example } from './agent';
import './agent.css';

export const metadata = { title: 'Ask Claude · jouleWise Tasks' };

// Ask Claude: the agent page. Opened from a task (?task=), it starts with that task in mind.
export default async function AgentPage({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  const me = await requireUser();
  const state = await getState();
  const task = sp.task ? state.tasks.find((t) => t.id === sp.task) : undefined;
  // The examples use real names from the app, so they work as they are.
  const client = shelfOf(state).filter((f) => f.key && f.key !== NONE).sort((a, b) => b.open - a.open)[0]?.name ?? 'Haldiram';
  const mate = state.users.find((u) => u.active && u.id !== me.id)?.name.split(' ')[0] ?? 'Ravi';
  const mine = state.tasks.filter((t) => t.status === 'open' && t.assigneeId === me.id);
  const late = mine.filter((t) => dueState(t.due).late).length;
  const examples: Example[] = task
    ? [
        { group: 'This task', items: [
          { text: 'What should I do next on this task?', send: true },
          { text: 'Break this task into checklist steps', send: true },
          { text: 'Draft a comment with where this task stands', send: true },
          { text: 'Move the due date to next Friday and tell me what changes', send: false },
        ] },
        { group: 'From a file', items: [
          { text: 'Read the attached file and update this task with what matters', send: false, attach: true },
          { text: 'Turn the action items in the attached file into steps on this task', send: false, attach: true },
        ] },
      ]
    : [
        { group: 'Ask about the work', items: [
          { text: late > 1 ? `Which of my ${late} overdue tasks should I do first?` : late ? 'What should I do about my overdue task?' : 'What is on my plate this week?', send: true },
          { text: 'Which tasks are overdue across the team, and who has them?', send: true },
          { text: `How is ${client} going: open, overdue and closed this month?`, send: true },
          { text: 'Who finished the most tasks on time in the last 30 days?', send: true },
          { text: 'What changed for me since yesterday?', send: true },
        ] },
        { group: 'Get things done', items: [
          { text: `Assign ${mate} a task for ${client}: `, send: false },
          { text: 'Move all my overdue tasks to next Monday', send: true },
          { text: `Comment on my ${client} task that `, send: false },
          { text: 'Close my task on … with the update: ', send: false },
        ] },
        { group: 'Work from a file', items: [
          { text: 'Read this and update the task it belongs to', send: false, attach: true },
          { text: 'Turn the action points in these minutes into tasks', send: false, attach: true },
          { text: 'Check this bill or quote against the task and tell me what is off', send: false, attach: true },
        ] },
        { group: 'Learn the app', items: [
          { text: 'How do ratings and shout-outs work?', send: true },
          { text: 'Who can open the Haldiram page, and how do I let someone in?', send: true },
        ] },
      ];
  return (
    <Agent
      on={agentOn()}
      me={{ id: me.id, first: me.name.split(' ')[0] }}
      task={task ? { id: task.id, title: task.title } : null}
      examples={examples}
    />
  );
}
