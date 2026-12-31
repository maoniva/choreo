// What T3 Code calls its own tools: name, to do it, doing it, done, with what, and what kind it is. The words are T3 Code's
// (packages/shared/src/t3McpToolPresentation.ts, MIT License, Copyright (c) 2026 T3 Tools Inc.).
const TOOLS = new Map(`
link_pull_request|Link|Linking|Linked|a pull request|link-pr
link_pull_requests|Link|Linking|Linked|pull requests|link-pr
unlink_pull_request|Unlink|Unlinking|Unlinked|a pull request|unlink-pr
unlink_pull_requests|Unlink|Unlinking|Unlinked|pull requests by state|unlink-pr
list_thread_pull_requests|Check|Checking|Checked|linked pull requests|list-prs
watch_pull_request|Watch|Watching|Watching|a pull request|watch-pr
unwatch_pull_request|Stop watching|Unwatching|Stopped watching|a pull request|unwatch-pr
write_pull_request_guides|Write|Writing|Started writing|review guides|write-pr-guides
read_pull_request_guide|Read|Reading|Read|a review guide|read-pr-guide
orchestrator_capabilities|Get|Getting|Got|orchestration capabilities|capabilities
delegate_task|Delegate|Delegating|Delegated|a child task|delegate
task_status|Get|Getting|Got|delegated task status|task-status
task_cancel|Cancel|Canceling|Requested cancellation of|a delegated task|task-cancel
schedule_task|Schedule|Scheduling|Scheduled|a task|schedule-create
list_scheduled_tasks|List|Listing|Listed|scheduled tasks|schedule-list
update_scheduled_task|Update|Updating|Updated|a scheduled task|schedule-update
delete_scheduled_task|Delete|Deleting|Requested deletion of|a scheduled task|schedule-delete
request_secret|Ask for|Asking for|Asked for|a secret|secret-request
create_threads|Create|Creating|Created|T3 threads|thread-create
t3_thread_start|Start|Starting|Started|a T3 thread|thread-create
t3_thread_list|List|Listing|Listed|T3 threads|thread-list
t3_thread_read|Read|Reading|Read|a T3 thread|thread-read
t3_thread_send|Send|Sending|Sent|to a T3 thread|thread-send
t3_thread_wait|Wait|Waiting|Waited|for a T3 thread|thread-wait
t3_workflow_stop|Stop|Stopping|Requested a stop for|a workflow|workflow-stop
t3_background_wait|Update|Updating|Updated|background waits|background-wait
t3_thread_interrupt|Interrupt|Interrupting|Requested an interrupt of|a T3 thread|thread-interrupt
t3_worktree_handoff|Hand off|Handing off|Handed off|thread to a git worktree|worktree-handoff
t3_worktree_status|Get|Getting|Got|thread worktree status|worktree-status
preview_status|Get|Getting|Got|preview browser status|browser
preview_open|Open|Opening|Opened|a page in the preview browser|browser
preview_navigate|Navigate|Navigating|Navigated|the preview browser|browser
preview_dialog|Respond|Responding|Responded|to a preview browser dialog|browser
preview_snapshot|Take a snapshot of|Taking a snapshot of|Took a snapshot of|the preview page|browser
preview_act|Use|Using|Used|the preview browser|browser
preview_click|Click|Clicking|Clicked|in the preview browser|browser
preview_press|Press|Pressing|Pressed|a key in the preview browser|browser
preview_type|Type|Typing|Typed|in the preview browser|browser
preview_hover|Hover|Hovering|Hovered|in the preview browser|browser
preview_select|Choose|Choosing|Chose|an option in the preview browser|browser
preview_drag|Drag|Dragging|Dragged|in the preview browser|browser
preview_upload|Upload|Uploading|Uploaded|files to the preview browser|browser
preview_scroll|Scroll|Scrolling|Scrolled|the preview browser|browser
preview_resize|Resize|Resizing|Resized|the preview browser|browser
preview_evaluate|Evaluate|Evaluating|Evaluated|script in the preview browser|browser
preview_wait_for|Wait|Waiting|Waited|for the preview page|browser
preview_set_appearance|Set|Setting|Set|preview browser appearance|browser
preview_recording_start|Start|Starting|Started|recording the preview browser|browser
preview_recording_stop|Stop|Stopping|Stopped|recording the preview browser|browser
device_list|List|Listing|Listed|simulators and emulators|device
device_open|Open|Opening|Opened|a device in the Device panel|device
device_screenshot|Take a screenshot of|Taking a screenshot of|Took a screenshot of|the device|device
device_close|Close|Closing|Closed|a device|device
run_scheduled_task_now|Run|Running|Requested a run of|a scheduled task|schedule-run
t3_queue|Manage|Managing|Managed|queued messages|queue-edit
t3_pending_request|Handle|Handling|Handled|pending questions|question-respond
t3_queue_list|List|Listing|Listed|queued messages|queue-list
t3_queue_read|Read|Reading|Read|a queued message|queue-read
t3_queue_edit|Edit|Editing|Edited|a queued message|queue-edit
t3_queue_cancel|Cancel|Canceling|Requested cancellation of|a queued run|queue-cancel
t3_queue_reorder|Reorder|Reordering|Reordered|a queued run|queue-reorder
t3_queue_promote_to_steer|Steer with|Steering with|Requested steering with|a queued message|queue-steer
t3_pending_request_list|List|Listing|Listed|pending questions|question-list
t3_pending_request_read|Read|Reading|Read|pending questions|question-read
t3_pending_request_respond|Answer|Answering|Answered|pending questions|question-respond
t3_thread_configuration|Read|Reading|Read|thread configuration|thread-configuration
t3_thread_configure|Use|Using|Used|thread model settings|thread-configure
t3_thread_transfer|Use|Using|Used|thread transfers|thread-fork
t3_thread_fork|Fork|Forking|Requested a fork of|this thread|thread-fork
t3_thread_merge_back|Merge|Merging|Requested a merge of|thread context|thread-merge
t3_thread_search|Search|Searching|Searched|thread content|thread-search
t3_thread_transfers|Read|Reading|Read|thread transfers|thread-transfers
t3_thread_organize|Organize|Organizing|Organized|a thread|thread-organize
t3_thread_update|Update|Updating|Updated|T3 thread metadata|thread-update
t3_worktree_list|List|Listing|Listed|workspace branches|worktree-list
t3_preview_list|List|Listing|Listed|preview tabs|browser
t3_preview_close|Close|Closing|Closed|a preview tab|browser
t3_environment_read|Read|Reading|Read|environment preferences|environment-read
t3_environment_links|List|Listing|Listed|linked environments|environment-links
t3_environment_link|Ask to link|Asking to link|Asked to link|an environment|environment-link
t3_environment_unlink|Forget|Forgetting|Forgot|a linked environment|environment-unlink
t3_environment_preferences_update|Update|Updating|Updated|environment preferences|environment-update
t3_thread_launch|Launch|Launching|Launched|a project thread|thread-create
t3_project_list|List|Listing|Listed|projects|project-list
t3_project_read|Read|Reading|Read|a project|project-read
t3_project_create|Register|Registering|Registered|a project|project-create
t3_project_update|Update|Updating|Updated|a project|project-update
t3_project_delete|Delete|Deleting|Deleted|a project|project-delete
t3_project_clone|Clone|Cloning|Cloned|a repository|project-clone
t3_attachment_prepare_upload|Prepare|Preparing|Prepared|an attachment upload|attachment-prepare
t3_attachment_discard|Discard|Discarding|Discarded|a pending attachment|attachment-discard
t3_thread_send_attachments|Send|Sending|Sent|attachments|attachment-send
html_preview|Preview|Previewing|Previewed|an HTML page|html-preview
html_render|Render|Rendering|Rendered|an HTML page|html-render
`.trim().split("\n").map((line) => { const [name, act, doing, done, what, kind] = line.split("|") as [string, string, string, string, string, string]; return [name, { act, doing, done, what, kind }]; }));

export type T3Tool = { act: string; doing: string; done: string; what: string; kind: string };
// A tool that takes an action shows as the tool of that action.
export const t3Tool = (name: unknown, input: unknown): T3Tool | null => {
  const own = /^mcp__t3[-_]?code(?:[-_]direct)?__(.+)$/i.exec(String(name ?? ""))?.[1];
  if (!own) return null;
  const action = (input as { action?: unknown } | null)?.action;
  return (typeof action === "string" && TOOLS.get(own === "preview_act" ? `preview_${action}` : `${own}_${action}`)) || (TOOLS.get(own) ?? null);
};
