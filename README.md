# Semester Planner

A Hebrew semester dashboard for keeping class meetings, assignments, catch-up sessions, and reviews in one place. This portfolio edition is adapted from the original planner and ships with sample data.

## Run the demo

From the repository root, run:

```sh
python -m http.server 8000
```

Open [localhost:8000](http://localhost:8000). No package installation or credentials are required.

Try adding an assignment, scheduling time for it, or turning a catch-up session into a review. Reload the page to see your changes persist in the same browser.

## Implementation

- `index.html` defines the interface and activity editor.
- `app.js` renders the timetable and activity views, handles edits and filters, and persists changes in browser storage.
- `activities.js` handles activity categories, deadlines, and urgency.
- `style.css` provides the responsive, right-to-left layout.

The original planner uses server storage and integrations. This demo uses synthetic schedule entries and browser-local storage.
