# Choreo

Choreo is where the owner starts work that agents do, follows it and steers it. These are its words for that work.

## Language

**Workspace**:
A codebase that work happens in, such as Notebook.
_Avoid_: Project, repo

**Project**:
One piece of work in a **Workspace**, from a small fix to a whole spec, with its own entry in the sidebar.
_Avoid_: Sprint, piece, task, run

**Thread**:
One conversation with one agent, with everything that agent did in it.
_Avoid_: Session, trace

**Lead thread**:
The **Thread** in which the owner and an agent decide what a **Project** does. Once a workflow builds the project, it is
the orchestrator's thread.
_Avoid_: Main thread, coordinator

**Runner**:
What a **Thread** runs on, such as T3 Code or Claude Code's cloud.
_Avoid_: Provider, environment, host

**Notes**:
The one document of a **Project** in which the owner writes down ideas and decisions.
_Avoid_: Description, scratchpad

**Artifact**:
A file or a link that an agent made for the owner to look at, such as a picture, a video, a web page or a report.
_Avoid_: Attachment, media, asset

**Number**:
Which ticket of its spec one was to start, from 1. It shows in a circle and never changes. Before a ticket starts it has only the **Tracker's number**.
_Avoid_: Order, index, id

**Tracker's number**:
What GitHub or Linear calls a ticket, such as #1200. Agents and the owner write this one, and addresses have it.
_Avoid_: Issue id, label

**Round**:
A review of a ticket, by one or more reviewers, with the fixes of what it found. In the ticket's own timeline it shows as one step.
_Avoid_: Iteration, pass, cycle

**Finding**:
One thing that a review says is wrong or could be better. It blocks or is a suggestion, and its answer is that it was fixed, or not changed and why.
_Avoid_: Issue, comment, remark
