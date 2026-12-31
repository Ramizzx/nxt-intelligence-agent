# Personalization and reader data

Public stories and briefings are accessible without an account. Today starts with AI and Technology interests. **Set up your briefing** opens optional device preferences for interests, profession, preferred categories, reading level, available time, English locale, companies, and topics. Settings can revise the same profile, disable ranking from reading activity, switch audio off, or reset learned preferences. Bookmarks, story follows, model watches, and reading progress live in the browser.

## Ranking and briefing length

Today starts from the editor’s lead and essential stories. Its base score uses editorial importance, recency, and a small novelty bonus. Explicit interests, preferred categories, company and topic follows, followed stories, model watches, profession, and reader feedback contribute bounded adjustments. Bookmarked stories get a boost when activity-based personalization is enabled. Stories marked read in earlier editions lose priority. Current-edition progress uses a stable selection as readers mark stories read. Longer briefings reserve a place for an important outside development when an eligible story exists and the initial selection has no such item.

The one-, five-, and ten-minute selections use a budget of 145 words per minute, including headlines. NXT selects complete sentences from existing verified explanations in the chosen reading mode. Ten-minute briefings can include how something works and its limitations. The screen displays the resulting estimate. The same copy feeds optional audio through an on-device English voice when the browser supplies one.

Catch Me Up accepts date, company, and technology filters. It deduplicates matching source URLs and normalized headlines, ranks eligible items, and presents the selected stories chronologically. For repeated coverage it identifies new verified claims when comparable earlier claims exist. Radar updates link to their dated snapshots. The **Weekly intelligence report** uses the seven-day edition window, reuses verified stories, and links to sources. Learning suggestions use curated documentation and rank it by the chosen interests, topics, and profession.

## Export and deletion

Settings exports the current browser’s reader profile, reading history, follows, votes, and demo history. **Clear device data** resets browser storage after a confirmation. Demo conversation history is scoped to this browser tab.

Live Ask accounts can export their stored conversations and synced bookmark IDs. Account operations resolve the subject from Supabase Auth and enforce account ownership in queries and row-level policies. Enable self-service deletion by configuring the server-side `NXT_SUPABASE_ADMIN_KEY` for the same Supabase project. The deletion form verifies the current account’s credentials before purging active NXT account data and calling the Supabase Admin API. Access to Ask stops when deletion starts, and the reader can retry a pending upstream deletion from Settings. [Supabase Admin deleteUser](https://supabase.com/docs/reference/javascript/auth-admin-deleteuser)

A short-lived deletion marker blocks in-flight writes. Run `uv run python -m apps.worker.nxt_worker privacy-prune` periodically in live mode to remove confirmed markers after 24 hours. Pending markers require a retry or an operator to confirm the upstream outcome. Supabase Auth audit records and database backup retention follow the deployment’s policies. Reader preferences use the device export and clear controls.
