# Demo video script (about 4 minutes)

Record the browser at http://localhost:3000 with a fresh account. Have `samples/` open in a file picker.

**0:00 Problem and promise (20 s).** "People decide things based on answers from their documents. This app answers only from your files, shows where every claim came from, and says so when it cannot answer."

**0:20 Sign up and upload (40 s).** Create an account. Drop `quarterly-report.pdf`, `vendor-agreement.docx`, `untrusted-notes.txt` and `handbook-v1/employee-handbook.pdf`. Point out the processing state, page and passage counts, and the warning on `untrusted-notes.txt`.

**1:00 Grounded answers with tables (50 s).** Ask "What was Europe's revenue in Q3?". Open source 1: show the page, the section, the highlighted quote and the table as stored. Ask "How long do I have to pay an invoice?" to show a DOCX source.

**1:50 Saying no (20 s).** Ask "Who won the 2018 World Cup?". Show the refusal. Mention that unsupported claims are removed even when a question is partly answerable.

**2:10 New version (40 s).** Ask the annual leave question (20 days). Upload `handbook-v2/employee-handbook.pdf`. Show v2, ask again (25 days), and point at the older answer now marked as based on version 1.

**2:50 Privacy and deletion (40 s).** In a private window sign up as a second user: empty library, cannot reach anything. Back in the first account, delete the handbook and show that the earlier answer quoting it has been removed from the chat.

**3:30 The decision I would defend hardest (30 s).** "Answers are shown only after verification: quotes are checked against the stored text, figures must match, and a second pass checks entailment. I chose that over streaming tokens, and I accept occasional abstentions, because the users said a wrong answer is worse than no answer."

Tips: run with `ANTHROPIC_API_KEY` set so answers are written by the model; without it the demo shows extractive mode.
