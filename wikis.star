# Mochi wiki app
# Copyright © 2026 Mochisoft OÜ
# SPDX-License-Identifier: AGPL-3.0-only
# This file is part of Mochi, licensed under the GNU AGPL v3 with the
# Mochi Application Interface Exception - see license.txt and license-exception.md.

# remote_error: a core transport failure (marked "transport") becomes a
# translated generic error with the detail logged; a far-end app answer passes
# through with its label, under remote_status. notify: the topic header label is
# `notifications.topic.<topic-with-dots>` in labels/<lang>.conf, mirroring
# forums.
def remote_error(a, response, code=502):
    if response.get("transport"):
        mochi.log.info("Remote transport error: %s", response.get("error", ""))
        a.error.label(remote_status(response, code), "errors.remote")
    else:
        # The remote sends a stable label key; localise it in the caller's language.
        a.error.label(remote_status(response, code), remote_key(response.get("error")))

# remote_key(value) -> the label a far end's refusal is shown under: its own key
# when that names one of this app's error labels, else errors.remote. The key is
# the peer's to choose, so a non-string, which aborted the action as a 500, or a
# key no label answers, which put the peer's own text in front of the user, is
# not shown. mochi.app.label answers an unknown key with the key itself.
def remote_key(value):
    if type(value) != "string" or not value.startswith("errors.") or len(value) > 100:
        return "errors.remote"
    if mochi.app.label(value) == value:
        return "errors.remote"
    return value

# remote_status is the status a far end's refusal is answered with here: its
# own code when that is an error status, else [code]. A 401 or 407 becomes 502:
# to every client of this server they mean the caller's own session or proxy
# wants signing in, and a peer's answer says nothing about either.
def remote_status(response, code=502):
    status = response.get("code", code)
    if type(status) == "float":
        status = int(status)
    if type(status) != "int" or status < 400 or status > 599:
        return code
    if status == 401 or status == 407:
        return 502
    return status

def notify(topic, object="", title="", body="", url="", name="", event_id=""):
    mochi.service.call("notifications", "send", topic, object, title, body, url, mochi.app.label("notifications.topic." + topic.replace("/", ".")), name, "", None, event_id)

# Database creation

def database_create():
    # Wikis table - source is the upstream wiki entity ID for joined wikis, server is the remote server URL
    # edit: on a replica, whether the source's last sync reply accepts this
    # person's edits (replica_editable); unused on a source. gone: on a
    # replica, set when its source said it was deleted (event_deleted); the
    # copy stays, read only. pull: when the pull whose keys `stale` holds began.
    mochi.db.execute("create table if not exists wikis (id text primary key, name text not null, home text not null default 'home', source text not null default '', server text not null default '', created integer not null, synced integer not null default 0, edit integer not null default 1, gone integer not null default 0, pull integer not null default 0)")

    # Pages table
    mochi.db.execute("create table if not exists pages (id text primary key, wiki text not null references wikis(id), page text not null, title text not null, content text not null, author text not null, created integer not null, updated integer not null, version integer not null default 1, deleted integer not null default 0)")
    mochi.db.execute("create unique index if not exists pages_wiki_page on pages(wiki, page)")
    mochi.db.execute("create index if not exists pages_wiki on pages(wiki)")
    mochi.db.execute("create index if not exists pages_updated on pages(updated)")
    mochi.db.execute("create index if not exists pages_author on pages(author)")

    # Revisions table
    mochi.db.execute("create table if not exists revisions (id text primary key, page text not null references pages(id), content text not null, title text not null, author text not null, name text not null default '', created integer not null, version integer not null, comment text not null default '')")
    mochi.db.execute("create index if not exists revisions_page on revisions(page)")
    mochi.db.execute("create index if not exists revisions_created on revisions(created)")

    # Tags table
    mochi.db.execute("create table if not exists tags (page text not null references pages(id), tag text not null, primary key (page, tag))")
    mochi.db.execute("create index if not exists tags_tag on tags(tag)")

    # Redirects table
    mochi.db.execute("create table if not exists redirects (wiki text not null references wikis(id), source text not null, target text not null, created integer not null, primary key (wiki, source))")

    # Pages a schema step moved off a name the app came to keep for its own
    # screens: source, the old name, which the clients would open as that
    # screen, and target, where the page went. Links in page text still name
    # source, and are sent to target where they are shown (canonical, the
    # info's moves). A step that moves a page records it here; a replica takes
    # its source's (moves_take).
    mochi.db.execute("create table if not exists moves (wiki text not null references wikis(id), source text not null, target text not null, primary key (wiki, source))")

    # Replicas table - downstream wikis that replicate from this wiki
    # identity: the person whose view access the fan-out checks, proved by
    # signature at registration. The id column is the replica ENTITY, which is
    # only ever an address - no access rule ever names it.
    mochi.db.execute("create table if not exists replicas (wiki text not null references wikis(id), id text not null, name text not null default '', identity text not null default '', subscribed integer not null, seen integer not null default 0, synced integer not null default 0, primary key (wiki, id))")

    # origin: the replica that submitted the comment over P2P ('' when local) -
    # the key for remote edit/delete. signature: the author's ed25519 signature;
    # origin proves which replica sent it, only this proves who wrote it. See
    # comment_create_payload.
    # page: the id of the page the comment is on, which a rename leaves
    # alone. slug: the page's slug an author signed in a comment made before
    # comments were kept by page id ("wikis.comment.create.1"), kept only to
    # verify that signature; "" for one signed over the id.
    mochi.db.execute("create table if not exists comments (id text primary key, wiki text not null references wikis(id), slug text not null default '', parent text not null default '', author text not null, name text not null default '', body text not null, created integer not null, edited integer not null default 0, deleted integer not null default 0, origin text not null default '', signature text not null default '', page text not null default '')")
    mochi.db.execute("create index if not exists comments_wiki on comments(wiki)")
    mochi.db.execute("create index if not exists comments_page on comments(page)")
    mochi.db.execute("create index if not exists comments_parent on comments(parent)")
    mochi.db.execute("create index if not exists comments_created on comments(created)")

    # RSS tokens: only the SHA256 is stored (the digest core keeps), so a leaked
    # backup holds no working feed credential.
    mochi.db.execute("create table if not exists rss (hash text not null primary key, entity text not null, mode text not null, created integer not null, unique(entity, mode))")

    # Outbound-request throttle. Core rate-limits inbound P2P and outbound HTTP
    # but not outbound mochi.remote.request, so the app has to bound its own.
    mochi.db.execute("create table if not exists throttle (key text not null primary key, last integer not null)")

    # On a replica, the rows a pull from the source has not yet named: each one
    # held when the pull began, by list (a SYNC_LISTS name) and key. What is
    # left when the last part has arrived is no longer the source's, and goes
    # (pull_finish).
    mochi.db.execute("create table if not exists stale (wiki text not null, list text not null, key text not null, primary key (wiki, list, key))")

    # On a replica, the rows an event from the source named while a pull is
    # under way, by list and key. A part the source read before that event
    # would put back what the event changed or removed, so the pull leaves
    # these as the events left them (pull_touch).
    mochi.db.execute("create table if not exists fresh (wiki text not null, list text not null, key text not null, primary key (wiki, list, key))")

    # Attachments now live in this database, owned by the shared library, rather
    # than in core's managed store.
    attachment_schema_create()
    attachment_schema_kind()

def database_upgrade(version):
    # Schema 2: drop replicas.peer - the core per-user directory carries the
    # route (#209, #220).
    if version == 2:
        for c in mochi.db.table("replicas"):
            if c["name"] == "peer":
                mochi.db.execute("alter table replicas drop column peer")
                break
    # Schema 3: drop the broadcast tables left behind when broadcast state moved
    # to the per-app system DB.
    if version == 3:
        for table in ["sequence", "log", "acknowledged", "received"]:
            mochi.db.execute("drop table if exists " + table)
    # Schema 4: comments.origin confines remote edit/delete to the submitting
    # replica. Existing rows default to '' and are therefore remotely immutable.
    if version == 4:
        found = False
        for c in mochi.db.table("comments"):
            if c["name"] == "origin":
                found = True
                break
        if not found:
            mochi.db.execute("alter table comments add column origin text not null default ''")
    # Schema 5: outbound-request throttle table (see throttled()).
    if version == 5:
        mochi.db.execute("create table if not exists throttle (key text not null primary key, last integer not null)")
    # Schema 6: rss stores the token's SHA256 rather than the token. Existing
    # rows are migrated by hashing what they hold, so every feed URL already in
    # a reader keeps working - the plaintext simply stops being retained.
    if version == 6:
        rows = mochi.db.rows("select token, entity, mode, created from rss") or []
        mochi.db.execute("drop table if exists rss")
        mochi.db.execute("create table if not exists rss (hash text not null primary key, entity text not null, mode text not null, created integer not null, unique(entity, mode))")
        for r in rows:
            mochi.db.execute("insert or ignore into rss (hash, entity, mode, created) values (?, ?, ?, ?)",
                mochi.crypto.hash.sha256(r["token"]), r["entity"], r["mode"], r["created"])
    # Schema 7: comments.signature, the author's own signature (see
    # comment_create_payload). Existing rows stay '' - their authorship cannot
    # be established after the fact; only inbound events require it.
    if version == 7:
        found = False
        for c in mochi.db.table("comments"):
            if c["name"] == "signature":
                found = True
                break
        if not found:
            mochi.db.execute("alter table comments add column signature text not null default ''")
    # Schema 8: attachments move into this database under the shared library;
    # existing rows come from core's transition bridge while one exists, else
    # from the export file core wrote before dropping its table.
    if version == 8 or version == 9 or version == 10:
    	# 9 and 10 re-run the step: a library installed ahead of its core update
    	# consumed those numbers without creating the table. The step is
    	# idempotent.
        attachment_schema_create()
        attachment_migrate()
    # Schema 11: the unreplicate retry is gone, and `unreplicated` existed only
    # to feed it. Nothing reads the table now, so drop it rather than leave it
    # accumulating rows on every unsubscribe.
    if version == 11:
        mochi.db.execute("drop table if exists unreplicated")
    # Schema 12: replicas.identity carries the person whose view access the
    # fan-out checks. Existing rows stay '' and keep falling back to the entity
    # until the replica re-registers with a signed identity.
    if version == 12:
        found = False
        for c in mochi.db.table("replicas"):
            if c["name"] == "identity":
                found = True
                break
        if not found:
            mochi.db.execute("alter table replicas add column identity text not null default ''")
    # Schema 13: where each wiki publishes on other networks, the copy of each
    # page there, and the publication each Bluesky account holds the wiki as
    # (the federation plan, phase 30).
    if version == 13:
        mochi.db.execute("create table if not exists publish (wiki text not null, account text not null, created integer not null, primary key (wiki, account))")
        mochi.db.execute("create table if not exists copies (page text not null, account text not null, address text not null, network text not null, remote text not null, url text not null default '', created integer not null, primary key (page, account))")
        mochi.db.execute("create index if not exists copies_remote on copies(account, remote)")
        mochi.db.execute("create table if not exists publications (wiki text not null, account text not null, uri text not null, created integer not null, primary key (wiki, account))")
    # Schema 14: attachment rows name the kind of thing they belong to. A wiki's
    # own files are an object's; a comment's are marked here, by the comment ids
    # this database holds. An id both a comment and a wiki hold came from a
    # peer's choice, as did the comment's author and any remote row's creator,
    # so its rows stay the wiki's.
    if version == 14:
        attachment_schema_kind()
        mochi.db.execute("update attachments set kind='comment' where kind='object' and object in (select id from comments) and object not in (select id from wikis)")
    # Schema 15: nothing publishes by itself any more, so the wikis' lists go.
    if version == 15:
        mochi.db.execute("drop table if exists publish")
    # Schema 16: nor does a shared page follow its copies: a share hands over
    # a copy of the page, tied to nothing, so the record of where each page's
    # copies and each wiki's Bluesky publications are goes. They stay where
    # they are.
    if version == 16:
        mochi.db.execute("drop table if exists copies")
        mochi.db.execute("drop table if exists publications")
    # Schema 17: a replica keeps the source's edit permission (wikis.edit), and
    # an access level is a ceiling: every level stored as a single allow is
    # written again with a deny above it, and a replica loses the + edit grant
    # its join wrote. Each replica resyncs soon after, which sets edit and the
    # * view grant from what its source answers.
    if version == 17:
        if not any([c["name"] == "edit" for c in mochi.db.table("wikis")]):
            mochi.db.execute("alter table wikis add column edit integer not null default 1")
        access_rewrite()
        for row in mochi.db.rows("select id from wikis where source!=''") or []:
            resync_defer(row["id"], 60)
    # Schema 18: a group's "No access" is one "*" deny, which core takes as a
    # veto over every group's grant on the wiki (access_ceiling): a group given
    # none before, a deny of each level, is written so again.
    if version == 18:
        access_veto()
    # Schema 19: a replica marks a source that said it was deleted (gone), and
    # a pull from the source keeps the rows it has not named yet (stale) from
    # its first part (pull) to its last, so that what the source no longer
    # holds goes from the replica too.
    if version == 19:
        columns = [c["name"] for c in mochi.db.table("wikis")]
        if "gone" not in columns:
            mochi.db.execute("alter table wikis add column gone integer not null default 0")
        if "pull" not in columns:
            mochi.db.execute("alter table wikis add column pull integer not null default 0")
        mochi.db.execute("create table if not exists stale (wiki text not null, list text not null, key text not null, primary key (wiki, list, key))")
    # Schema 20: a replica keeps the rows an event from its source named while
    # a pull runs (fresh), which that pull's parts then leave as the events
    # left them.
    if version == 20:
        mochi.db.execute("create table if not exists fresh (wiki text not null, list text not null, key text not null, primary key (wiki, list, key))")
    # Schema 21: a comment is kept by the id of the page it is on, which a
    # rename leaves alone; the slug it held stays only as what its signature
    # was made over. Each takes the page at its slug, else the page renamed
    # away from that slug most recently, which a rename left its comments
    # behind on; one whose slug names neither is left on no page.
    if version == 21:
        columns = [c["name"] for c in mochi.db.table("comments")]
        if "slug" not in columns:
            mochi.db.execute("drop index if exists comments_page")
            mochi.db.execute("alter table comments rename column page to slug")
            mochi.db.execute("alter table comments add column page text not null default ''")
        mochi.db.execute("update comments set page=coalesce((select id from pages where pages.wiki=comments.wiki and pages.page=comments.slug), '') where page=''")
        mochi.db.execute("update comments set page=coalesce((select r.page from revisions r join pages p on p.id=r.page where p.wiki=comments.wiki and json_extract(case when json_valid(r.comment) then r.comment else '{}' end, '$.key')='revisions.renamed' and json_extract(case when json_valid(r.comment) then r.comment else '{}' end, '$.args.old')=comments.slug order by r.created desc limit 1), '') where page=''")
        mochi.db.execute("create index if not exists comments_page on comments(page)")

    if version == 22:
        # A page at a name the app keeps for its own screens - "tag" since
        # schema 21, and a reserved name in any case, as the web router matches
        # one - cannot be opened. It moves to the first name after it that no
        # page or redirect holds: name-2, name-3 and on. Its comments,
        # revisions and tags follow by page id; the redirects to it and the
        # wiki's home follow the name. Every host runs this step over the same
        # pages in the same order, so a replica moves its copy as its source
        # does and nothing is sent. Each move is recorded (moves), so a link
        # in another page's text that names the old name still reaches it.
        # The list is this step's own: a later change to reserved_pages is a
        # step of its own.
        mochi.db.execute("create table if not exists moves (wiki text not null references wikis(id), source text not null, target text not null, primary key (wiki, source))")
        reserved = ["401", "403", "404", "500", "503", "assets", "changes", "find", "images", "new", "search", "settings", "tag", "tags"]
        held = mochi.db.rows("select id, wiki, page from pages where lower(page) in (" + ", ".join(["?"] * len(reserved)) + ") order by id", *reserved) or []
        for row in held:
            if row["page"].lower() not in reserved:
                continue
            number = 2
            name = row["page"] + "-2"
            while mochi.db.exists("select 1 from pages where wiki=? and page=?", row["wiki"], name) or mochi.db.exists("select 1 from redirects where wiki=? and source=?", row["wiki"], name):
                number += 1
                name = row["page"] + "-" + str(number)
            mochi.db.execute("update pages set page=? where id=?", name, row["id"])
            mochi.db.execute("update redirects set target=? where wiki=? and target=?", name, row["wiki"], row["page"])
            mochi.db.execute("update wikis set home=? where id=? and home=?", name, row["wiki"], row["page"])
            mochi.db.execute("insert or ignore into moves (wiki, source, target) values (?, ?, ?)", row["wiki"], row["page"], name)

    if version == 23:
        # The moves table, for a database that ran step 22 before it laid and
        # filled the table itself.
        mochi.db.execute("create table if not exists moves (wiki text not null references wikis(id), source text not null, target text not null, primary key (wiki, source))")

    if version == 24:
        # A live page beats a redirect from its own slug (canonical), so such
        # a redirect only hides the page from a client that reads redirects
        # first, and would shadow the page again should it move. Each goes.
        # Every host runs this step over the same pages and redirects, so a
        # replica drops its copy as its source does and nothing is sent; one
        # whose copy differs is put right by its next pull, which drops a
        # redirect the source no longer names.
        mochi.db.execute("delete from redirects where exists (select 1 from pages where pages.wiki=redirects.wiki and pages.page=redirects.source and pages.deleted=0)")

# Has this outbound operation run within `seconds`? Records the attempt when
# not. Core rate-limits inbound P2P and outbound HTTP but not outbound
# mochi.remote.request, so the app bounds itself.
def throttled(key, seconds):
    now = mochi.time.now()
    row = mochi.db.row("select last from throttle where key=?", key)
    if row and now - row["last"] < seconds:
        return True
    mochi.db.execute("delete from throttle where last < ?", now - 3600)
    mochi.db.execute("replace into throttle (key, last) values (?, ?)", key, now)
    return False

# Wraps throttled() for the actions that reach a named wiki: both the shared
# outbound budget and the per-target one must allow the call.
def outbound_throttled(operation, target):
    if throttled("outbound", 2):
        return True
    return throttled(operation + ":" + (target or ""), 10)

def update_replica_seen(wiki, replica_id):
    now = mochi.time.now()
    mochi.db.execute("update replicas set seen=?, synced=? where wiki=? and id=?", now, now, wiki, replica_id)

# Helper: Get wiki from request, validating it exists
def get_wiki(a):
    wiki = a.input("wiki")
    if not wiki:
        return None
    return mochi.db.row("select * from wikis where id=?", wiki)

# Access levels, lowest first; each includes those below it and "edit" includes
# delete. "none" stores deny rules for every level; "manage" is separate and
# never grantable here (owner only).
ACCESS_LEVELS = ["view", "edit"]

# access_ceiling sets a subject's level on a resource as a ceiling: an allow
# for every operation the level includes and a deny for every one above it, so
# "none" denies both. A single allow view left edit to broader rules - the
# + edit grant of a public wiki, a group - and "View only" kept editing.
# action_access_set and the step that rewrites levels stored before this share
# it. A group's "none" is a single "*" deny instead: core takes a group's "*"
# deny as a veto over every group's grant on the resource, where its denies of
# both levels lost to another of the member's groups allowing one. The rules
# go in one write, replacing every rule the subject held on the resource, so
# a failure part way cannot leave it with some of them or none - "View only"
# without its edit deny. No rule wikis does not set is lost: "manage" is
# never granted here.
def access_ceiling(subject, resource, level, granter):
    if subject.startswith("@") and level == "none":
        rules = {"*": False}
    else:
        top = ACCESS_LEVELS.index(level) if level in ACCESS_LEVELS else -1
        rules = {op: i <= top for i, op in enumerate(ACCESS_LEVELS)}
    mochi.access.replace(subject, resource, rules, granter)

# access_fold turns a resource's rules into one row per subject, the row the
# access list shows: the subject's widest allow (* above manage above the
# levels, highest level first), or "none" with grant 0 when it holds no allow,
# a group's single "*" deny among them. A ceiling is several rows, and the
# clients show the first row they get for a subject.
def access_fold(rules):
    ranks = {"*": 100, "manage": 50}
    for i in range(len(ACCESS_LEVELS)):
        ranks[ACCESS_LEVELS[i]] = i
    chosen = {}
    order = []
    for rule in rules or []:
        subject = rule.get("subject", "")
        if subject not in chosen:
            chosen[subject] = rule
            order.append(subject)
            continue
        best = chosen[subject]
        if not rule.get("grant"):
            continue
        if not best.get("grant") or ranks.get(rule.get("operation"), -1) > ranks.get(best.get("operation"), -1):
            chosen[subject] = rule
    folded = []
    for subject in order:
        rule = chosen[subject]
        if not rule.get("grant"):
            rule = dict(rule)
            rule["operation"] = "none"
            rule["grant"] = 0
        folded.append(rule)
    return folded

# access_veto gives each group holding no allow on a wiki this user owns the
# single "*" deny a group's "none" is (access_ceiling), for the none stored
# before as a deny of each level.
def access_veto():
    for row in mochi.db.rows("select id from wikis") or []:
        if len(mochi.entity.get(row["id"])) == 0:
            continue
        resource = "wiki/" + row["id"]
        groups = {}
        for rule in mochi.access.list.resource(resource) or []:
            subject = rule.get("subject", "")
            if subject.startswith("@"):
                groups.setdefault(subject, []).append(rule)
        for subject, rules in groups.items():
            if any([rule.get("grant") for rule in rules]):
                continue
            if len(rules) == 1 and rules[0].get("operation") == "*":
                continue
            access_ceiling(subject, resource, "none", rules[0].get("granter", ""))

# access_rewrite re-sets every subject holding an allow on a wiki this user
# owns as a ceiling at the highest level it is allowed, for the levels stored
# as a single allow before levels were ceilings. A subject holding a * row (the
# owner) keeps its rules, and so does one holding only denies (already "none").
# On a replica the + edit grant its join wrote goes first: the source accepts
# no edit on its strength, and as a ceiling it would let anyone signed in here
# view a replica the source no longer shows to everyone.
def access_rewrite():
    for row in mochi.db.rows("select id, source from wikis") or []:
        if len(mochi.entity.get(row["id"])) == 0:
            continue
        resource = "wiki/" + row["id"]
        rules = mochi.access.list.resource(resource) or []
        if row["source"]:
            for rule in rules:
                if rule.get("subject") == "+" and rule.get("operation") == "edit" and rule.get("grant"):
                    mochi.access.revoke("+", resource, "edit")
            rules = mochi.access.list.resource(resource) or []
        subjects = {}
        order = []
        for rule in rules:
            subject = rule.get("subject", "")
            if subject not in subjects:
                subjects[subject] = []
                order.append(subject)
            subjects[subject].append(rule)
        for subject in order:
            rules = subjects[subject]
            if any([rule.get("operation") == "*" for rule in rules]):
                continue
            top = None
            for rule in rules:
                if rule.get("grant") and rule.get("operation") in ACCESS_LEVELS:
                    if top == None or ACCESS_LEVELS.index(rule["operation"]) > ACCESS_LEVELS.index(top["operation"]):
                        top = rule
            if top == None:
                continue
            access_ceiling(subject, resource, top["operation"], top.get("granter", ""))

# Ceiling on replicas per wiki. Generous enough that no real subscriber base
# reaches it, low enough that the row count cannot be driven to the database's
# page cap by an attacker minting sender entities.
REPLICAS_MAXIMUM = 10000


# Helper: Check if current user has access to perform an operation
# Uses hierarchical access levels: edit grants view, view is base level.
# Users with "manage" or "*" permission automatically have all permissions.
# The "delete" operation is treated as "edit" (edit includes delete).
def check_access(a, wiki_id, operation):
    resource = "wiki/" + wiki_id
    user = None
    if a.user and a.user.identity:
        user = a.user.identity.id

    # A write on a replica goes to its source, which decides: without the
    # source's edit permission no local rule, the replica owner's * included,
    # lets it start.
    if operation in ("edit", "delete") and not replica_editable(wiki_id):
        return False

    # Owner has full access. Gate on a real authenticated user: mochi.entity.get
    # keys on the thread-local effective user, which for an anonymous request to a
    # public action is the entity owner. Without the `user and` guard an anonymous
    # caller is treated as the owner and bypasses the access rules below.
    if user and mochi.entity.get(wiki_id):
        return True

    # Manage or wildcard grants full access
    if mochi.access.check(user, resource, "manage") or mochi.access.check(user, resource, "*"):
        return True

    # Map "delete" to "edit" (edit includes delete capability)
    if operation == "delete":
        operation = "edit"

    # For hierarchical levels, check if user has the required level or higher
    # ACCESS_LEVELS is ordered lowest to highest: ["view", "edit"]
    if operation in ACCESS_LEVELS:
        op_index = ACCESS_LEVELS.index(operation)
        for level in ACCESS_LEVELS[op_index:]:
            if mochi.access.check(user, resource, level):
                return True

    return False

# Helper: Check if remote user (from event header) has access to perform an operation
# Uses same hierarchical levels as check_access.
def check_event_access(user_id, wiki_id, operation):
    resource = "wiki/" + wiki_id

    # Owner has full access - check if requester owns the wiki entity
    entity = mochi.entity.info(wiki_id)
    mochi.log.debug("check_event_access: user_id=%s wiki_id=%s entity=%s", user_id, wiki_id, entity)
    if entity and entity.get("creator") == user_id:
        mochi.log.debug("check_event_access: user is owner, granting access")
        return True

    # Manage or wildcard grants full access
    if mochi.access.check(user_id, resource, "manage") or mochi.access.check(user_id, resource, "*"):
        mochi.log.debug("check_event_access: user has manage/* access")
        return True

    # Map "delete" to "edit" (edit includes delete capability)
    if operation == "delete":
        operation = "edit"

    # For hierarchical levels, check if user has the required level or higher
    if operation in ACCESS_LEVELS:
        op_index = ACCESS_LEVELS.index(operation)
        for level in ACCESS_LEVELS[op_index:]:
            result = mochi.access.check(user_id, resource, level)
            mochi.log.debug("check_event_access: access.check(%s, %s, %s) = %s", user_id, resource, level, result)
            if result:
                return True

    mochi.log.debug("check_event_access: access denied for user=%s resource=%s operation=%s", user_id, resource, operation)
    return False

# Helper: Validate that event sender is authorized to push updates
# Returns True if valid, False otherwise. Updates replica seen timestamp if valid.
def validate_event_sender(wikirow, wiki, sender):
    source = wikirow.get("source")
    if source:
        # Replica wiki: only accept from our source
        return sender == source
    # Source wiki: only accept from registered replicas
    if not mochi.db.exists("select 1 from replicas where wiki=? and id=?", wiki, sender):
        return False
    update_replica_seen(wiki, sender)
    return True

# Authorise a replica-originated mutation. validate_event_sender proves only
# that the sender is a registered replica; on the source it must also hold
# `operation` access. Source -> replica is always allowed. Given the event, a
# refusal is answered (replica_refuse), so the replica does not keep a change
# the source never took.
def replica_can(wikirow, wiki, sender, operation, e=None):
    # access-ok: source -> replica propagation; validate_event_sender already
    # proved sender == our recorded source.
    if wikirow.get("source"):
        return True
    allowed = replica_permits(wiki, sender, operation)
    if not allowed and e != None:
        replica_refuse(e, wiki, sender, operation)
    return allowed

# replica_refuse tells a registered replica that the source refused its event,
# with the event's name and the ids it named, so the replica discards the
# change it applied locally and resyncs (event_refused). Without an answer the
# replica kept text nobody else has: its version ran ahead of the source's, so
# later resyncs skipped the page. One answer per refused event, to a sender
# validate_event_sender has already found among the replicas.
def replica_refuse(e, wiki, sender, operation):
    content = {"event": e.header("event"), "operation": operation}
    # revision: the one a refused page edit wrote, which the replica drops
    # while keeping the page.
    for field in ["id", "page", "tag", "source", "revision"]:
        value = e.content(field)
        if type(value) == "string" and value and len(value) <= SYNC_KEY:
            content[field] = value
    mochi.message.send({"from": wiki, "to": sender, "service": "wikis", "event": "refused"}, content)

# replica_permits is replica_can's question on a source: may this registered
# replica do `operation`.
def replica_permits(wiki, sender, operation):
    # The replica entity is an address, never the subject of an access rule:
    # grants go to person identities and to the * / + wildcards. Check the
    # identity the replica proved when it registered, exactly as broadcast_event
    # and event_author already do - checking the entity refused every
    # replica-originated edit to a private wiki, silently, after the replica had
    # applied it locally. A replica with no proved identity is nobody: it may
    # take what anyone may (a public wiki's fan-out), never write - asked as
    # its entity, the + edit grant counted it as someone signed in, and a
    # person the owner had denied edited on through a fresh unsigned entity.
    row = mochi.db.row("select identity from replicas where wiki=? and id=?", wiki, sender)
    if row and row["identity"]:
        return check_event_access(row["identity"], wiki, operation)
    if operation != "view":
        return False
    return mochi.access.check(None, "wiki/" + wiki, "view")

# error_message_timeout: core calls this when a fan-out to a replica aged out
# undelivered. Remove them only when the directory shows no host left
# (locations == 0) - definitely gone, not a transient outage or a server
# migration in progress.
def error_message_timeout(e):
    if e.detail.get("locations", 1) != 0:
        return
    replica_drop(e.entity)

# error_subscriber_unreachable: core suspended this replica - every delivery
# across the whole evict window failed with no contradicting success - and
# asks us to drop them so fan-out stops paying for a dead host. If they
# return, they re-replicate.
def error_subscriber_unreachable(e):
    replica_drop(e.entity)

# replica_drop removes a replica from every wiki it replicates and revokes its
# broadcast replay record there, which deleting the row alone leaves behind.
def replica_drop(replica):
    for r in mochi.db.rows("select wiki from replicas where id=?", replica) or []:
        mochi.db.execute("delete from replicas where wiki=? and id=?", r["wiki"], replica)
        mochi.broadcast.subscriber.remove(r["wiki"], replica)

# error_broadcast_gap: core calls this when an unfillable broadcast gap was
# skipped and events were permanently lost. broadcast/resync can't replay a
# pruned gap, so pull a fresh full snapshot. The broadcast key is the source
# wiki's id; a replica is an entity of its own that names the source in its row.
def error_broadcast_gap(e):
    for row in mochi.db.rows("select id from wikis where source=?", e.entity) or []:
        request_resync(row["id"])


# idle_resync_age: how long without applying any broadcast from a replica's
# source wiki before the next view re-registers as a replica (the source may
# have pruned us after a long idle). Matches core's broadcast_log_age.
idle_resync_age = 7 * 86400

# The seconds after a pull of a wiki in which request_resync starts no other.
RESYNC_THROTTLE = 60

# Pull a fresh sync dump from the source when an event references a page or
# comment we have not seen; import_sync_dump applies it idempotently. budget is
# the seconds the call may spend on parts after the first, SYNC_TIME when None
# (it is defined after this). force, for a resync the user asks for, starts it
# at once whatever is under way.
def request_resync(wiki_id, budget=None, force=False):
    """Answers what became of the pull: "complete" when every part of a fresh
    dump was fetched and applied within this call, "continuing" when a
    continuation (schedule_sync) takes the rest, "deferred" when another pull
    was under way or one ran within the last minute, "unanswered" when the
    source did not answer and "failed" when a part did not import. A first
    part that goes unanswered is tried again by a continuation, as a later
    one is, so a page event_refused dropped is not left missing until some
    other event asks again."""
    row = mochi.db.row("select source, server, synced, gone from wikis where id=?", wiki_id)
    if not row or not row["source"]:
        return "failed"
    # A source that said it was deleted answers no pull, and the copy keeps
    # what it holds.
    if row["gone"]:
        return "failed"
    now = mochi.time.now()
    # A pull under way, its continuation pending, finishes first: one started
    # beside it would take the wiki again from the start. One within the last
    # minute stands. What asked for this one - a gap, an event naming what is
    # not held - may need what they read before it, so it runs after them
    # rather than not at all.
    pending = sync_pending(wiki_id, "schedule_sync")
    throttle = development("resync/throttle", RESYNC_THROTTLE)
    if not force and (pending or (row["synced"] and now - row["synced"] < throttle)):
        resync_defer(wiki_id, throttle + 1 if pending else throttle + 1 - (now - row["synced"]))
        return "deferred"
    mochi.db.execute("update wikis set synced=? where id=?", now, wiki_id)
    pull_begin(wiki_id, now)
    peer = None
    if row["server"]:
        peer = mochi.remote.peer(row["server"])
    # The reply is attacker-controlled: a scalar or null raises on .get and
    # aborts whichever handler triggered the resync.
    dump = sync_fetch(row["source"], peer, SYNC_START)
    if not sync_received(dump):
        sync_resume(wiki_id, row["source"], row["server"], "unanswered", SYNC_START, 0, pull=now)
        return "unanswered"
    outcome, cursor, parts = sync_follow(wiki_id, row["source"], peer, dump, now, 0, budget)
    notify_websocket(wiki_id)
    if outcome != "complete":
        sync_resume(wiki_id, row["source"], row["server"], outcome, cursor, parts, pull=now)
        return "continuing" if outcome in ("stopped", "unanswered") else outcome
    sync_completed(wiki_id, row["source"], now)
    return "complete"

# sync_pending(wiki_id, event) -> bool: whether a scheduled event of the wiki
# is pending.
def sync_pending(wiki_id, event):
    for scheduled in mochi.schedule.list():
        if scheduled.event == event and scheduled.data.get("wiki") == wiki_id:
            return True
    return False

# resync_defer(wiki_id, wait) puts off a resync request_resync could not start
# for wait seconds, once a wiki however often it is asked for meanwhile.
def resync_defer(wiki_id, wait):
    if not sync_pending(wiki_id, "schedule_resync"):
        mochi.schedule.after("schedule_resync", {"wiki": wiki_id}, wait)

# schedule_resync(e): a resync put off (resync_defer), put off again while a
# pull still runs.
def schedule_resync(e):
    if e.source != "schedule":
        return
    wiki_id = e.data.get("wiki", "")
    if not mochi.text.valid(wiki_id, "entity"):
        return
    request_resync(wiki_id)

# Deliver a replicate/unreplicate to a source that may no longer resolve
# (private entities never list; public entries expire offline). A stored
# "p2p/<peer>" server pins the queue row to that peer so the send parks until it
# reconnects; hostname servers route via the directory - resolving here would
# dial on a view path.
def registration_send(server, headers, content):
    peer = server[len("p2p/"):] if server and server.startswith("p2p/") else ""
    if peer:
        mochi.message.send.peer(peer, headers, content)
    else:
        mochi.message.send(headers, content)

# Forward a replica's change to its source. A private source is absent from
# the directory, so the send is pinned to the peer the join stored.
def source_send(wiki, event, content):
    registration_send(wiki.get("server"),
        {"from": wiki["id"], "to": wiki["source"], "service": "wikis", "event": event},
        development_answer("upstream/" + event, content))

# The peer a replica reaches its source at: the one its join pinned, else the
# one the directory lists for the source. Empty when neither places it; an
# event handler stops there, since a server address would mean a fetch.
def source_peer(wiki):
    server = wiki.get("server") or ""
    if server.startswith("p2p/") and mochi.text.valid(server[len("p2p/"):], "peer"):
        return server[len("p2p/"):]
    entry = mochi.directory.get(wiki["source"])
    location = entry.get("location") if type(entry) == "dict" else None
    if type(location) == "string" and location.startswith("p2p/") and mochi.text.valid(location[len("p2p/"):], "peer"):
        return location[len("p2p/"):]
    return ""

# Re-register with the source when the subscription has gone idle
# (idle_resync_age): event_replicate is idempotent and pushes a sync dump.
# touch() is keyed by source, so a dead source is poked once per window.
def maybe_resubscribe(a, wiki_id):
    user_id = a.user.identity.id if a.user else None
    if not user_id:
        return
    row = mochi.db.row("select source, name, server, gone from wikis where id=?", wiki_id)
    if not row or not row["source"] or row["gone"]:
        return
    source = row["source"]
    if mochi.time.now() - mochi.broadcast.seen(source) <= idle_resync_age:
        return
    registration_send(row["server"],
        {"from": wiki_id, "to": source, "service": "wikis", "event": "replicate"},
        replicate_content(row["name"], wiki_id, source, user_id))
    mochi.broadcast.touch(source)

# Helper: Broadcast event to all replicas of a wiki via the durable
# broadcast log. Sequence + log + gap-detection live in core. Replicas
# whose view access has been revoked are filtered out client-side
# before handing the recipient list to mochi.broadcast.send. A replica's own
# change goes back to it too: what the source stored is the replica's copy
# then, a version the source assigned included. Within a transaction (handle)
# the replicas are read through it, and the event goes when it commits, so
# the fan-out runs in the order the changes did; a core from before
# transactions sent broadcasts sends it at once, still within the lock.
def broadcast_event(wiki, event, data, handle=None):
    if not wiki:
        return
    resource = "wiki/" + wiki
    replicas = (handle or mochi.db).rows("select id, identity from replicas where wiki=?", wiki) or []
    recipients = []
    for r in replicas:
        if not replica_allowed(r, resource):
            # Leaving it out stops delivery, not replay - see replicas_revalidate.
            # Revoked here as well because access also narrows without the app
            # hearing of it (a group change), and before the send, so the event
            # it is about to log can never be replayed to them.
            mochi.broadcast.subscriber.remove(wiki, r["id"])
            continue
        # A replica is a private entity on the subscriber's server, not
        # directory-listed; the core per-user directory carries the route
        # (learned when the replica registered), so no app-level peer pin.
        recipients.append(r["id"])
    if handle and hasattr(handle, "broadcast"):
        handle.broadcast(wiki, wiki, recipients, "wikis", event, data)
    else:
        mochi.broadcast.send(wiki, wiki, recipients, "wikis", event, data)

# replica_allowed reports whether a replica may receive the wiki's fan-out. The
# replica entity is an address, never the subject of an access rule: grants go
# to person identities and to the * / + wildcards. Check the identity the
# replica proved when it registered; one with none is asked about as nobody
# (None), so only a wiki anyone may view reaches it - asked as its entity, a
# + grant counted it as someone signed in.
def replica_allowed(replica, resource):
    return mochi.access.check(replica["identity"] or None, resource, "view")

# sync_public mirrors onto a replica whether its source lets anyone read: the
# * view grant as a ceiling when it does, no * rule at all when it does not or
# does not say (a source predating the field). Written only when it differs,
# since every part of every sync carries it.
def sync_public(wiki, public):
    resource = "wiki/" + wiki
    held = {}
    for rule in mochi.access.list.resource(resource) or []:
        if rule.get("subject") == "*":
            held[rule.get("operation")] = 1 if rule.get("grant") else 0
    if public:
        if held == {"view": 1, "edit": 0}:
            return
        info = mochi.entity.info(wiki)
        access_ceiling("*", resource, "view", info.get("creator", "") if info else "")
    elif held:
        for op in ACCESS_LEVELS + ["*"]:
            mochi.access.revoke("*", resource, op)

# replica_editable reports whether a wiki's writes may go ahead as far as its
# source is concerned: always on a source, and on a replica only while the
# source's last sync reply said it accepts this person's edits. Without it a
# view-only reader's edits succeeded here, went upstream, were refused without
# an answer, and left the replica holding text nobody else has.
def replica_editable(wiki_id):
    row = mochi.db.row("select source, edit, gone from wikis where id=?", wiki_id)
    if not row or not row["source"]:
        return True
    return row["edit"] == 1 and row["gone"] == 0

# replicas_revalidate revokes the broadcast replay record of every replica that
# no longer passes the view check. broadcast_event leaves such a replica out of
# the fan-out, which stops delivery but not replay: core keeps its subscription
# record on the log's own clock, so a revoked reader could otherwise resync the
# edits made after their access was withdrawn. The replica row stays, so a
# reader granted view again is recorded by the next fan-out.
def replicas_revalidate(wiki):
    resource = "wiki/" + wiki
    for r in mochi.db.rows("select id, identity from replicas where wiki=?", wiki) or []:
        if not replica_allowed(r, resource):
            mochi.broadcast.subscriber.remove(wiki, r["id"])

# Tell any open wiki UI that content changed; keyed by the wiki's fingerprint,
# matching the web's websocket key. Distinct from notify(), which sends
# push/email.
def notify_websocket(wiki, kind="", page="", previous=""):
    if not wiki:
        return
    fp = mochi.entity.fingerprint(wiki)
    if not fp:
        return
    # What changed, so an open page reloads only what it shows: kind is
    # "edit", "pages" (a page created, deleted or renamed - previous is the
    # old slug), "comment", "tag", "redirect" or "attachment", and page the
    # slug concerned. Without a kind - settings, a renamed wiki, a sync dump -
    # a client reloads everything, as it did for every change before.
    frame = {"type": "wiki/update", "wiki": wiki}
    if kind:
        frame["kind"] = kind
    if page:
        frame["page"] = page
    if previous:
        frame["previous"] = previous
    mochi.websocket.write(fp, frame)

# Helper: Remove attachment references from content
def remove_attachment_references(content, attachment_id):
    ref = "attachments/" + attachment_id
    if ref not in content:
        return content

    result = []
    for line in content.split("\n"):
        if ref not in line:
            result.append(line)
            continue

        # Process line to remove attachment references
        new_line = ""
        i = 0
        while i < len(line):
            # Check for markdown image: ![alt](url)
            if i < len(line) - 1 and line[i:i+2] == "![":
                close_bracket = line.find("](", i)
                if close_bracket != -1:
                    close_paren = line.find(")", close_bracket)
                    if close_paren != -1:
                        url = line[close_bracket+2:close_paren]
                        if ref in url:
                            # Skip this image reference
                            i = close_paren + 1
                            continue
                new_line += line[i]
                i += 1
            # Check for markdown link: [text](url)
            elif line[i] == "[" and (i == 0 or line[i-1] != "!"):
                close_bracket = line.find("](", i)
                if close_bracket != -1:
                    close_paren = line.find(")", close_bracket)
                    if close_paren != -1:
                        url = line[close_bracket+2:close_paren]
                        if ref in url:
                            # Skip this link reference
                            i = close_paren + 1
                            continue
                new_line += line[i]
                i += 1
            else:
                new_line += line[i]
                i += 1

        # A line that held only the reference becomes blank rather than
        # disappearing - dropping it would merge the paragraphs either side.
        result.append(new_line if new_line.strip() else "")

    return "\n".join(result)

# The slug a page is read and written at: the slug itself where a live page
# holds it, else a redirect's target where the slug is a redirect's source,
# else the slug. Reads and writes both resolve through it, so a name that
# shows one page saves and deletes that page and not a second one the
# redirect would then hide; and a live page beats a redirect from its own
# slug, so no redirect held from before that rule, or brought by a pull,
# hides a page or sends its edits to another.
def canonical(wiki, slug):
    if mochi.db.exists("select 1 from pages where wiki=? and page=? and deleted=0", wiki, slug):
        return slug
    redirect = mochi.db.row("select target from redirects where wiki=? and source=?", wiki, slug)
    if redirect:
        return redirect["target"]
    # A page a schema step moved off a reserved name, which a client that does
    # not read the wiki's moves still asks for by the old one; and on from the
    # name it moved to, should a rename since have left a redirect there.
    moved = mochi.db.row("select target from moves where wiki=? and source=?", wiki, slug)
    if moved:
        onward = mochi.db.row("select target from redirects where wiki=? and source=?", wiki, moved["target"])
        return onward["target"] if onward else moved["target"]
    return slug

# Most moves a sync answer carries for one wiki, which holds one for each page
# that stood at a reserved name when a step moved it.
MOVES_MAXIMUM = 100

# moves_take(handle, wiki, moves): a replica takes its source's moves, the
# sync answer's old name to new, in place of its own: a replica made after the
# source's step moved a page holds the page at its new name only. A source
# that predates moves sends none, and the replica keeps what its own step
# recorded. Each is held to what a move can be: from a reserved name to a name
# a page may take.
def moves_take(handle, wiki, moves):
    if type(moves) != "dict" or len(moves) > MOVES_MAXIMUM:
        return
    handle.execute("delete from moves where wiki=?", wiki)
    for source, target in moves.items():
        if type(source) != "string" or type(target) != "string":
            continue
        if text_length(source) > 100 or not word_characters(source) or not slug_reserved(source) or slug_problem(target):
            continue
        handle.execute("insert or ignore into moves (wiki, source, target) values (?, ?, ?)", wiki, source, target)

# Helper: Get page by slug, following redirects
def get_page(wiki, slug):
    return mochi.db.row("select * from pages where wiki=? and page=? and deleted=0", wiki, canonical(wiki, slug))

# page_deleted(wiki, slug) -> the deleted page a slug shows, as get_page
# reads it, or None.
def page_deleted(wiki, slug):
    return mochi.db.row("select * from pages where wiki=? and page=? and deleted!=0", wiki, canonical(wiki, slug))

# history_page(a, wiki, slug) -> the page whose history a request reads: the
# live one at the slug, or for someone who may edit the wiki a deleted one, so
# a delete can be undone from history.
def history_page(a, wiki, slug):
    page = mochi.db.row("select * from pages where wiki=? and page=? and deleted=0", wiki, slug)
    if page or not check_access(a, wiki, "edit"):
        return page
    return mochi.db.row("select * from pages where wiki=? and page=? and deleted!=0", wiki, slug)

# Most internal links one page's missing-link check considers; beyond this the
# highlighting is truncated rather than costing an anonymous reader a worker.
WIKI_LINKS_MAXIMUM = 500

# Helper: Extract internal wiki links from markdown content
def extract_wiki_links(content):
    links = []
    # Membership is a dict, not `url not in links`: that scan is linear, so
    # deduping n links costs n^2 comparisons, and n is attacker-chosen.
    seen = {}
    i = 0
    while i < len(content):
        # Look for markdown link pattern: [text](url)
        if content[i] == '[':
            # Find closing bracket
            j = i + 1
            depth = 1
            while j < len(content) and depth > 0:
                if content[j] == '[':
                    depth += 1
                elif content[j] == ']':
                    depth -= 1
                j += 1
            # Check if followed by (url)
            if j < len(content) and content[j] == '(':
                k = j + 1
                while k < len(content) and content[k] != ')':
                    k += 1
                if k < len(content):
                    url = content[j+1:k]
                    # Skip external links and attachments
                    if not url.startswith("http://") and not url.startswith("https://") and not url.startswith("//"):
                        if not url.startswith("attachments/") and not url.startswith("-/attachments/") and "/-/attachments/" not in url:
                            # Clean up the URL (remove anchors, query strings)
                            if "#" in url:
                                url = url.split("#")[0]
                            if "?" in url:
                                url = url.split("?")[0]
                            if url and url not in seen:
                                seen[url] = True
                                links.append(url)
                                if len(links) >= WIKI_LINKS_MAXIMUM:
                                    return links
                    i = k
        i += 1
    return links

# Helper: Find which linked pages don't exist
def find_missing_links(wiki, content):
    links = extract_wiki_links(content)
    if not links:
        return []

    # Two queries for the whole page rather than two per link. This runs for
    # anonymous readers of a public wiki, so its cost is the reader's, and the
    # page that sets it is written by anyone with edit access.
    placeholders = ", ".join(["?" for link in links])
    present = {}
    for row in mochi.db.rows(
        "select page from pages where wiki=? and deleted=0 and page in (" + placeholders + ")",
        wiki, *links,
    ) or []:
        present[row["page"]] = True
    for row in mochi.db.rows(
        "select source from redirects where wiki=? and source in (" + placeholders + ")",
        wiki, *links,
    ) or []:
        present[row["source"]] = True
    # A link to a page's name before a schema step moved it, which the clients
    # send on to the page (the info's moves).
    for row in mochi.db.rows(
        "select source from moves where wiki=? and source in (" + placeholders + ")",
        wiki, *links,
    ) or []:
        present[row["source"]] = True

    missing = []
    for link in links:
        if link not in present:
            missing.append(link)
    return missing

# Names a page may not take: the client would route them to one of its own
# screens. The list is owned by the web router plus the server's files routes
# (assets, images), not by app.json, and covers domain-entity routing where a
# bare /<page> sits beside every screen - do not trim it to the /<wiki>/<page>
# siblings. A page's own screens (edit, history, ...) are no siblings: the
# router mounts one tree per routing context, so /<wiki>/<page>/<screen> never
# meets /<page>/<screen>. tag is: /tag/<tag> and /<page>/<screen> both match
# /tag/edit.
reserved_pages = [
    "401", "403", "404", "500", "503",
    "assets", "changes", "find", "images", "new",
    "search", "settings", "tag", "tags",
]

# Helper: is this slug (or `home` value) safe to use as a page name?
# `home` may carry slashes, so only the first segment can shadow a route. The
# web router matches without regard to case, so "Settings" opens the settings
# screen as "settings" does: the name is compared lowercased.
def slug_reserved(slug):
    if not slug:
        return False
    return slug.split("/")[0].lower() in reserved_pages

# What is wrong with this slug, as a label key, or None. Every slug path, local
# action and remote event, goes through here: the charset rule is what stops a
# planted `../delete` collapsing into another route in the client's
# `pages/<slug>` request. Callers check emptiness; slug_reserved alone tolerates
# slashes for `home`.
def slug_problem(slug):
    if text_length(slug) > 100:
        return "errors.url_too_long"
    if slug.startswith("-"):
        return "errors.page_names_starting_with_are_reserved"
    if not word_characters(slug):
        return "errors.page_url_can_only_contain_letters_numbers_hyphens_and_unders"
    if slug_reserved(slug):
        return "errors.page_name_reserved"
    return None

# What is wrong with this tag, as a label key, or None. Applied on the event
# path too: tags is keyed (page, tag), so every distinct unbounded value is
# another row. Callers check emptiness.
def tag_problem(tag):
    if text_length(tag) > 50:
        return "errors.tag_too_long_max_50_characters"
    if not word_characters(tag):
        return "errors.invalid_tag"
    return None

# word_characters(value) -> bool: whether value is letters and digits of any
# script, with the marks that write them (a Devanagari vowel sign, a Hebrew
# point), hyphens and underscores, and nothing else: no ".", "/" or other
# character a path acts on. A byte at a time, as elems() reads a string,
# every letter outside ASCII was refused.
def word_characters(value):
    return mochi.text.valid(value, "^[\\p{L}\\p{M}\\p{Nd}_-]+$")

# text_length(s) -> int: how many characters s holds, as a limit stated to a
# person in characters counts them. len() counts UTF-8 bytes, so text in any
# script outside ASCII met each such limit two to four times sooner.
def text_length(s):
    return len(list(s.codepoints()))

# Does this global id already belong to a DIFFERENT wiki? Every wiki a user
# holds shares one database, so a sync dump could otherwise overwrite - and via
# event_sync read back - another wiki's rows. `handle` is the caller's open
# transaction: import_sync_dump's reads must see its own uncommitted writes.
def foreign_page(page_id, wiki_id, handle=None):
    if not page_id:
        return False
    query = "select wiki from pages where id=?"
    row = handle.row(query, page_id) if handle else mochi.db.row(query, page_id)
    return row != None and row["wiki"] != wiki_id

def foreign_comment(comment_id, wiki_id, handle=None):
    if not comment_id:
        return False
    query = "select wiki from comments where id=?"
    row = handle.row(query, comment_id) if handle else mochi.db.row(query, comment_id)
    return row != None and row["wiki"] != wiki_id

# True unless the page is one we hold for this wiki. Used for rows that hang off
# a page (revisions, tags): an unknown page id is refused outright, since the
# dump's own pages are imported first and anything still missing is either
# another wiki's or fabricated.
def page_outside_wiki(page_id, wiki_id, handle=None):
    if not page_id:
        return True
    query = "select 1 from pages where id=? and wiki=?"
    if handle:
        return not handle.exists(query, page_id, wiki_id)
    return not mochi.db.exists(query, page_id, wiki_id)

# P2P version fields are never type-checked by core. A non-integer stored in the
# column breaks every later comparison (Starlark refuses to order across types).
# A source assigns its own versions to what replicas send (page_version), so a
# version can no longer pin a page above later edits; the bound is the largest
# integer every client reads exactly, so a page a replica's sender pinned near
# the old one still takes the source's next version.
def valid_version(value):
    return type(value) == "int" and value > 0 and value < 9007199254740992

# page_version(wikirow, existing, version) -> the version a page event is
# stored under: on a source the next of its own, whatever the replica sent -
# the replica's count is its own, and one far ahead pinned the page above
# every later edit - and on a replica the source's, as sent. A source echoes
# what it stored to every replica, the sender included, so the sender takes
# the version the source gave its edit.
def page_version(wikirow, existing, version):
    if wikirow.get("source"):
        return version
    return existing["version"] + 1 if existing else 1

# page_clash(handle, wiki, id, page) -> whether another page of the wiki holds
# the slug a page event names. pages(wiki, page) is unique, so writing over
# the clash would abort the handler and hold the stream behind it. handle is
# the event's transaction.
def page_clash(handle, wiki, id, page):
    row = handle.row("select id from pages where wiki=? and page=?", wiki, page)
    return row != None and row["id"] != id

# redirect_clash(handle, wiki, page, existing) -> whether a page event names a
# slug this wiki holds a redirect from, which local writes to that name
# follow while no live page holds it (canonical): stored there, the page and
# the redirect would both claim the name.
# A redirect that leads to the page itself, as a rename back to a name it left
# meets, goes with the event instead, in its transaction (handle). Only an
# event that puts the page at the slug is judged: one for a page already there
# changes nothing about what the name shows.
def redirect_clash(handle, wiki, page, existing):
    if existing and existing["page"] == page:
        return False
    redirect = handle.row("select target from redirects where wiki=? and source=?", wiki, page)
    if not redirect:
        return False
    if existing and redirect["target"] == existing["page"]:
        handle.execute("delete from redirects where wiki=? and source=?", wiki, page)
        return False
    return True

# clash_answer(e, wikirow, wiki, sender) answers a page event whose slug
# another page holds (page_clash), once the event's transaction has ended: a
# source refuses the replica's change (replica_refuse), which drops its copy;
# a replica pulls from its source, which takes the slug back from the page the
# source no longer has there.
def clash_answer(e, wikirow, wiki, sender):
    if wikirow.get("source"):
        request_resync(wiki)
    else:
        replica_refuse(e, wiki, sender, "slug")

# page_take(handle, wiki, id, slug): the source names page id at slug, so
# another page this replica holds there no longer is: the source moved it, or
# never had it. That page is set aside under a slug no page can be given
# (slug_problem refuses "~"), until the pull names it at its own slug or, at
# its end, removes it unnamed (pull_finish). pages(wiki, page) is unique, so
# writing over the holder aborted the import, and every later one. Answers
# whether page id may take the slug: not from a holder an event from the source
# put there since the pull began (pull_fresh), which is newer than the part;
# the events that move the two pages follow.
def page_take(handle, wiki, id, slug):
    holder = handle.row("select id from pages where wiki=? and page=?", wiki, slug)
    if not holder or holder["id"] == id:
        return True
    if pull_fresh(handle, wiki, "pages", holder["id"]):
        return False
    handle.execute("update pages set page=? where id=?", "~" + holder["id"], holder["id"])
    return True

# revision_held(handle, page, id, title, content): whether the revision an
# event names is held here already: that id on the page, with the event's
# text. A second delivery of an edit carries all of it; an edit naming an id
# an earlier version holds carries other text, and is kept under an id
# derived from it (revision_identifier), not dropped as a repeat. handle is
# the event's transaction.
def revision_held(handle, page, id, title, content):
    if type(id) != "string" or not id:
        return False
    return handle.exists("select 1 from revisions where id=? and page=? and title=? and content=?", id, page, title, content)

# revision_adopt(handle, page, version, id): a revision this replica made, which
# its source has stored under the version it assigned, is held here under that
# version too, so the echo and the dump find the one row rather than adding a
# second. handle is mochi.db or an import's transaction.
def revision_adopt(handle, page, version, id):
    if type(id) != "string" or not id:
        return
    held = handle.row("select page, version from revisions where id=?", id)
    if held and held["page"] == page and str(held["version"]) != str(version):
        handle.execute("update revisions set version=? where id=?", version, id)

# System revision comments are stored as a label key plus arguments so each
# reader and peer renders them in their own language; a user-supplied comment is
# plain text and passes through untouched.
def system_comment(key, **args):
    return json.encode({"key": key, "args": args})

def revision_comment(stored):
    if not stored or not stored.startswith("{"):
        return stored
    decoded = json.decode(stored, None)
    if type(decoded) != "dict":
        return stored
    # A user comment is plain text in this same column, told apart from a system
    # one only by the leading brace, so every shape below must hold before the
    # label call. A non-string key, or args that are not a mapping of scalars,
    # aborted the handler - and with it page history, the changes list and both
    # public RSS feeds, as a 500 for every reader, until the row was edited out.
    key = decoded.get("key")
    if type(key) != "string" or not key.startswith("revisions."):
        return stored
    args = decoded.get("args", {})
    if type(args) != "dict":
        return stored
    for name, value in args.items():
        if type(name) != "string" or type(value) not in ("string", "int"):
            return stored
    return mochi.app.label(key, **args)

# create_revision(page, title, content, author, name, version, comment, handle)
# -> the id of a revision made here. handle is the change's transaction.
def create_revision(page, title, content, author, name, version, comment, handle=None):
    id = mochi.uid()
    now = mochi.time.now()
    (handle or mochi.db).execute("insert into revisions (id, page, content, title, author, name, created, version, comment) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id, page, content, title, author, name, now, version, comment)
    return id

# page_send(wiki, handle, event, data, base): a page change made here in the
# transaction handle, which read the page's version and wrote the next, goes
# out. A source sends it to its replicas as the transaction commits
# (broadcast_event), so the fan-out runs in the order the changes took their
# versions, a replica's edit arriving meanwhile included; a replica sends it
# upstream once it has committed, naming the base it was made from
# (page_base).
def page_send(wiki, handle, event, data, base):
    if wiki.get("source"):
        handle.commit()
        data["base"] = base
        source_send(wiki, event, data)
    else:
        broadcast_event(wiki["id"], event, data, handle)
        handle.commit()

# revision_identifier(lookup, page, version, id) -> the id a peer-named
# revision of page at version is stored under. The peer's own is kept when this
# revision is already held under it, or when it has the shape of an id minted
# here and no other revision holds it, so every holder keeps the one row a
# resync's dump then finds held. Any other id is stored under one derived from
# it, the same on every holder and every resync: a page's address carries the
# id, so it may hold nothing else, and an id another page or version holds
# would be dropped by insert or ignore, leaving the edit out of every history.
# lookup is mochi.db.row or a transaction's row.
def revision_identifier(lookup, page, version, id):
    if type(id) == "string" and id != "":
        held = lookup("select page, version from revisions where id=?", id)
        if held:
            if held["page"] == page and str(held["version"]) == str(version):
                return id
        elif mochi.text.valid(id, "id"):
            return id
    return revision_derived(page, version, id)

# revision_derived(page, version, id) -> the id a peer's revision of page at
# version is stored under when its own cannot be (revision_identifier).
def revision_derived(page, version, id):
    return mochi.crypto.hash.sha256(str(page) + "/" + str(version) + "/" + str(id))[:32]

# revision_key(lookup, page, version, id) -> the id a dump's revision is held
# under here: its own where this page holds it, at whatever version, since
# revision_adopt then moves it to the dump's; else the one
# revision_identifier stores it under.
def revision_key(lookup, page, version, id):
    held = lookup("select page from revisions where id=?", id)
    if held and held["page"] == page:
        return id
    return revision_identifier(lookup, page, version, id)

# page_base(page, version, handle) -> what a replica's change to a page was
# made from, sent upstream as the event's base: the version the replica held,
# and the revision it held at that version ("" for none, as a delete leaves).
# The source takes the change only where it still holds the page there
# (base_current). handle is the change's transaction.
def page_base(page, version, handle=None):
    row = (handle or mochi.db).row("select id from revisions where page=? and version=? order by rowid desc limit 1", page, version)
    return {"version": version, "revision": row["id"] if row else ""}

# base_current(handle, e, existing) -> whether a replica's page event was made
# from the page as this source holds it now: the base it names is the page's
# version here, and the revision it held at that version is this source's
# there, by its own id or by one derived from either side's
# (revision_derived). An edit queued while the source was out of reach, made
# from a version since overtaken, would otherwise write over every edit after
# it; and the replica's own edit not yet stored here, under a version number
# the source has since given another's, would pass for that one. A page the
# source does not hold has no base but version 0.
def base_current(handle, e, existing):
    base = e.content("base")
    if base == None:
        # Compatibility allowance: a replica from before bases were sent names
        # none, and its change is taken as it was. Drop this once replicas
        # have had a release that sends one.
        return True
    if type(base) != "dict":
        return False
    version = base.get("version")
    if type(version) == "float":
        version = int(version)
    revision = base.get("revision")
    if type(version) != "int" or type(revision) != "string":
        return False
    if not existing:
        return version == 0 and revision == ""
    if version != existing["version"]:
        return False
    held = handle.rows("select id from revisions where page=? and version=?", existing["id"], version) or []
    if not held:
        return revision == ""
    for row in held:
        if revision == row["id"] or revision == revision_derived(existing["id"], version, row["id"]) or row["id"] == revision_derived(existing["id"], version, revision):
            return True
    return False

# author_name(author) -> the name an author resolves to, or "" for a value the
# lookup would refuse: mochi.entity.name raises on anything that is not an
# entity id or a fingerprint, and one such row stored before authors were
# checked would otherwise take a page's history and the changes list down.
def author_name(author):
    if type(author) != "string" or not (mochi.text.valid(author, "entity") or mochi.text.valid(author, "fingerprint")):
        return ""
    return mochi.entity.name(author) or ""

# revision_note(comment) -> a peer's revision comment as stored: text, within
# the dump's length, or none. A control character in one would break every
# holder's RSS feed.
def revision_note(comment):
    if type(comment) != "string" or text_length(comment) > 1000 or not mochi.text.valid(comment, "text"):
        return ""
    return comment

# event_revision(e, lookup, page, version) -> (id, comment): the revision a
# page event carries, stored under the id its sender stored it under, so every
# holder keeps one row that a resync's dump then finds held; and its comment. A
# sender from before events carried them names neither: a fresh id, and no
# comment. lookup is the event's transaction's row.
def event_revision(e, lookup, page, version):
    id = e.content("revision")
    if id == None or id == "":
        id = mochi.uid()
    else:
        id = revision_identifier(lookup, page, version, id)
    return id, revision_note(e.content("comment"))

_PERSON_ASSETS = ("avatar", "banner", "favicon", "style", "information")

# Proxy a comment author's person asset from the people service.
def action_comment_asset(a):
    asset = a.input("asset")
    if asset not in _PERSON_ASSETS:
        a.error.label(404, "errors.unknown_asset")
        return
    # The route is public, so gate it: without this, knowing a comment id let an
    # anonymous caller confirm that identity participated in a private wiki, and
    # the 200-vs-404 answer is itself an oracle for the id.
    wiki = get_wiki(a)
    if not wiki or not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.access_denied")
        return
    # Bind the comment to the route wiki so this can't resolve a comment (and
    # its author) in a wiki the URL doesn't name.
    row = mochi.db.row("select author from comments where id=? and wiki=?", a.input("comment"), wiki["id"])
    return asset_serve(a, row["author"] if row else "", "people", asset)

# Proxy a revision author's person asset from the people service.
def action_revision_asset(a):
    asset = a.input("asset")
    if asset not in _PERSON_ASSETS:
        a.error.label(404, "errors.unknown_asset")
        return
    # Public route - gate it before resolving anyone (see action_comment_asset).
    wiki = get_wiki(a)
    if not wiki or not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.access_denied")
        return
    # Bind the revision to the route wiki (via its page) so this can't resolve a
    # revision author in a wiki the URL doesn't name.
    row = mochi.db.row("select r.author from revisions r join pages p on r.page=p.id where r.id=? and p.wiki=?", a.input("revision"), wiki["id"])
    return asset_serve(a, row["author"] if row else "", "people", asset)

# ACTIONS

# Create a new wiki entity
def action_create(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    name = a.input("name")
    if not name or not mochi.text.valid(name, "name"):
        a.error.label(400, "errors.invalid_name")
        return
    if text_length(name) > 100:
        a.error.label(400, "errors.name_too_long")
        return

    privacy = a.input("privacy") or "public"
    if privacy not in ["public", "private"]:
        a.error.label(400, "errors.invalid_privacy_setting")
        return

    # Create entity for the wiki (returns entity ID string)
    entity = mochi.entity.create("wiki", name, privacy, "")
    if not entity:
        a.error.label(500, "errors.failed_to_create_wiki_entity")
        return

    # Register wiki in the database
    now = mochi.time.now()
    mochi.db.execute("insert into wikis (id, name, created) values (?, ?, ?)", entity, name, now)

    # Set up access rules based on privacy
    creator = a.user.identity.id
    resource = "wiki/" + entity
    if privacy == "public":
        mochi.access.allow("*", resource, "view", creator)
        mochi.access.allow("+", resource, "edit", creator)
    mochi.access.allow(creator, resource, "*", creator)

    fingerprint = mochi.entity.fingerprint(entity)
    return {"data": {"id": entity, "name": name, "home": "home", "fingerprint": fingerprint}}

# Join an existing remote wiki by creating a local copy
# Produce a mochi://<server-peer>/<wiki> share link for a wiki the caller
# owns. The link conveys location only - a private wiki still requires view
# grants (the sync dump and the update fan-out are both access-gated) (#209).
def action_share(a): # wikis_share
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return
    wiki_id = a.input("wiki")
    if not mochi.text.valid(wiki_id, "entity"):
        a.error.label(400, "errors.wiki_id_is_required")
        return
    if not mochi.entity.get(wiki_id):  # gated on a.user above
        a.error.label(403, "errors.access_denied")
        return
    # A subscribed copy is not where the wiki lives: a link to it would make
    # a copy of the copy, which nothing updates. It shares its source instead.
    wiki = mochi.db.row("select id, source, server, gone from wikis where id=?", wiki_id)
    if wiki and wiki["source"]:
        if wiki["gone"]:
            a.error.label(410, "errors.source_deleted")
            return
        peer = source_peer(wiki)
        if not peer and wiki["server"]:
            peer = mochi.remote.peer(wiki["server"]) or ""
        if not peer:
            a.error.label(502, "errors.unable_to_connect_to_server")
            return
        return {"data": {"link": "mochi://" + peer + "/" + wiki["source"], "peer": peer, "wiki": wiki["source"]}}
    peer = mochi.server.id()
    return {"data": {"link": "mochi://" + peer + "/" + wiki_id, "peer": peer, "wiki": wiki_id}}

# Resolve a pasted mochi://<peer>/<wiki> share link to the wiki's name, so the
# find page can show the real wiki before joining (#209).
def action_probe(a): # wikis_probe
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return
    url = a.input("url", "")
    if not url.startswith("mochi://"):
        a.error.label(400, "errors.invalid_url")
        return
    rest = url[len("mochi://"):]
    if "/" not in rest:
        a.error.label(400, "errors.invalid_url")
        return
    link_peer, path = rest.split("/", 1)
    link_wiki = path.split("/")[0]
    if not link_peer or not mochi.text.valid(link_wiki, "entity"):
        a.error.label(400, "errors.invalid_url")
        return
    # The target comes from a pasted URL, so this is the easiest place to aim
    # this server's outbound traffic at an entity of the caller's choosing.
    if outbound_throttled("probe", link_wiki):
        a.error.label(429, "errors.too_many_requests")
        return
    response = mochi.remote.request(link_wiki, "wikis", "information", {"wiki": link_wiki}, link_peer)
    # link_peer/link_wiki come from a user-pasted URL, so a hostile peer can
    # answer with a non-dict; check before .get to avoid a raw-traceback 500.
    if not response or type(response) != "dict":
        a.error.label(502, "errors.unable_to_connect_to_server")
        return
    if response.get("error"):
        remote_error(a, response, 404)
        return
    # The link names a copy: follow it once to the source the copy names, so
    # the join is of the wiki that is kept up to date. A source that is itself
    # a copy is not followed again.
    source = response.get("source")
    if type(source) == "string" and mochi.text.valid(source, "entity") and source != link_wiki:
        source_peer_id = response.get("peer")
        if type(source_peer_id) != "string" or not mochi.text.valid(source_peer_id, "peer"):
            source_peer_id = ""
        # The request has spent the shared outbound budget on the link above:
        # the hop to the source answers only to that target's own.
        if throttled("probe:" + source, 10):
            a.error.label(429, "errors.too_many_requests")
            return
        response = mochi.remote.request(source, "wikis", "information", {"wiki": source}, source_peer_id)
        if not response or type(response) != "dict":
            a.error.label(502, "errors.unable_to_connect_to_server")
            return
        if response.get("error"):
            remote_error(a, response, 404)
            return
        if response.get("source"):
            a.error.label(400, "errors.invalid_url")
            return
        link_wiki = source
        link_peer = source_peer_id
    return {"data": {
        "id": link_wiki,
        "name": response.get("name", ""),
        "fingerprint": response.get("fingerprint", ""),
        "class": "wiki",
        "peer": link_peer,  # join pins the same peer for the sync
        "remote": True
    }}

def action_join(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return
    started = mochi.time.now()

    # Get the remote wiki entity ID and optional server or peer
    source = a.input("target")
    server = a.input("server")
    peer = a.input("peer")  # from a mochi://<peer>/<wiki> share link
    if not source:
        a.error.label(400, "errors.target_wiki_entity_id_is_required")
        return
    if not mochi.text.valid(source, "entity"):
        a.error.label(400, "errors.invalid_target")
        return

    # Check if we already have a wiki tracking this source
    existing = mochi.db.row("select * from wikis where source=?", source)
    if existing:
        a.error.label(400, "errors.already_joined_this_wiki")
        return

    # A wiki held here - the caller's own, or a copy they already joined - is
    # never a source of another copy: a join of one's own wiki would replicate
    # it to itself, and the copy and the source would answer each other.
    if mochi.db.exists("select 1 from wikis where id=?", source):
        a.error.label(400, "errors.cannot_join_own_wiki")
        return

    if outbound_throttled("join", source):
        a.error.label(429, "errors.too_many_requests")
        return

    # Connect via the share link's peer, the specified server, or directory lookup
    if not peer and server:
        peer = mochi.remote.peer(server)

    # Sync data from the remote wiki first to get the name
    dump = sync_fetch(source, peer, SYNC_START)
    # source/peer are user-supplied; guard against a non-dict answer before .get.
    if not sync_received(dump):
        # A refusal is the remote's answer, not a failure here: the sync dump is
        # view-gated, so an ungranted join arrives as 403 and must stay a 403.
        code = dump.get("code") if type(dump) == "dict" else None
        if code == 403 or code == "403":
            a.error.label(403, "errors.access_denied")
            return
        a.error.label(500, "errors.failed_to_sync_from_remote_wiki")
        return

    # Get the wiki name from the sync response. It is remote-authored and goes
    # straight into an entity name and the sidebar, so hold it to the same rule
    # action_rename applies locally.
    # The name and home page are taken once, here: after the join they are the
    # replica's own, and no later pull writes over them.
    name = dump.get("name") or ""
    if type(name) != "string" or not name or not mochi.text.valid(name, "name") or text_length(name) > 100:
        name = mochi.app.label("wiki.joined")
    home = dump.get("home")
    if type(home) != "string" or not home or slug_problem(home):
        home = "home"

    # Create a new local entity for this wiki (private so it's not added to directory)
    entity = mochi.entity.create("wiki", name, "private", "")
    if not entity:
        a.error.label(500, "errors.failed_to_create_wiki_entity")
        return

    # Register wiki in the database with source and server tracking
    now = mochi.time.now()
    stored = server or ("p2p/" + peer if peer else "")
    mochi.db.execute("insert into wikis (id, name, home, source, server, created) values (?, ?, ?, ?, ?, ?)",
        entity, name, home, source, stored, now)

    # Set up access rules, and below them the registration, before the pull:
    # a join whose pull stops short still leaves a replica its creator holds
    # and the source updates, never an orphan. Whether anyone may read the
    # replica is the source's answer, which each part's import mirrors
    # (sync_public), not the entity's privacy. No + edit: an edit made here
    # goes to the source, which accepts it on the person's own access alone.
    creator = a.user.identity.id
    resource = "wiki/" + entity
    mochi.access.allow(creator, resource, "*", creator)

    # Register as a replica with the source wiki to receive updates. A private
    # source is not in the directory, so pin the peer we joined through.
    content = replicate_content(name, entity, source, creator)
    if peer:
        mochi.message.send.peer(peer,
            {"from": entity, "to": source, "service": "wikis", "event": "replicate"},
            content)
    else:
        mochi.message.send(
            {"from": entity, "to": source, "service": "wikis", "event": "replicate"},
            content
        )
    mochi.broadcast.touch(source)

    # Import the first part into the new local wiki and answer: each further
    # part may take 30 seconds to arrive, past what a client waits for the
    # join, and a join tried again is refused as already joined. What is left
    # goes to a continuation (schedule_sync), which tells an open page after
    # each window; a part that fails leaves the replica partial rather than
    # undoing the join, and the next resync pulls the dump again and fills it in.
    pull_begin(entity, started)
    outcome, cursor, parts = sync_follow(entity, source, peer, dump, started, budget=0)
    notify_websocket(entity)
    if outcome == "complete":
        sync_completed(entity, source, started)
    else:
        sync_resume(entity, source, stored, outcome, cursor, parts, pull=started)

    fingerprint = mochi.entity.fingerprint(entity)
    return {"data": {"id": entity, "name": name, "source": source, "fingerprint": fingerprint, "home": home}}

# Sync a replica with its source at once (the Sync button). It registers with
# the source again, so a source that dropped this replica after a long silence
# takes it back, and pulls a fresh dump past request_resync's own minute and
# any pull under way. The event handlers heal a replica by themselves on the
# next event; this is for a user who will not wait.
def action_resync(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return
    # Gate before answering: the wiki is addressed by the route, so without this
    # a stranger could force someone else's replica to pull and re-import, and
    # the answers below would tell them which wikis are replicas.
    if not check_access(a, wiki["id"], "manage"):
        a.error.label(403, "errors.access_denied")
        return
    if not wiki.get("source"):
        a.error.label(400, "errors.no_upstream_wiki")
        return
    if wiki.get("gone"):
        a.error.label(410, "errors.source_deleted")
        return
    # A press starts a pull at once, which is right for a user pressing Sync
    # but leaves nothing else bounding how often they can press it.
    if outbound_throttled("resync", wiki["id"]):
        a.error.label(429, "errors.too_many_requests")
        return
    source_send(wiki, "replicate", replicate_content(wiki.get("name") or "", wiki["id"], wiki["source"], a.user.identity.id))
    # Answered after the first part, as a join is: each further part may take
    # 30 seconds to arrive, past what a client waits. A continuation takes the
    # rest, and synced says whether the first was the last.
    outcome = request_resync(wiki["id"], 0, True)
    if outcome == "unanswered":
        a.error.label(502, "errors.unable_to_connect_to_server")
        return
    if outcome == "failed":
        a.error.label(500, "errors.failed_to_import_sync_data")
        return
    return {"data": {"ok": True, "synced": outcome == "complete"}}

# Revoke a wiki's RSS access tokens (the core tokens, not just the rss rows) so a
# removed wiki's ?token= URL stops authenticating. No-op when the wiki has no RSS
# tokens, so it is safe to call from every wiki-removal path.
def rss_tokens_revoke(entity_id):
    for r in mochi.db.rows("select hash from rss where entity=?", entity_id) or []:
        mochi.token.delete(r["hash"])
    mochi.db.execute("delete from rss where entity=?", entity_id)

# Remove a wiki's comments with their attachments. attachment_clear(wiki_id)
# does not reach these: a comment's attachments are keyed on the comment id, and
# the orphan sweep skips any file that still has a row.
def delete_wiki_comments(wiki_id):
    for row in mochi.db.rows("select id from comments where wiki=?", wiki_id) or []:
        for att in (attachment_list(row["id"], wiki_id, kind="comment") or []):
            attachment_delete(att["id"])  # attachment-ok: this wiki's comments' rows, for callers that checked manage (action_delete, action_unsubscribe)
    mochi.db.execute("delete from comments where wiki=?", wiki_id)

def action_delete(a):
    if not a.user:
        a.error.label(401, "errors.authentication_required")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "manage"):
        a.error.label(403, "errors.access_denied")
        return

    wiki_id = wiki["id"]

    # Delete all dependent data in order (respecting foreign keys)
    # 1. Delete tags (references pages)
    mochi.db.execute("""
        delete from tags where page in (
            select id from pages where wiki=?
        )
    """, wiki_id)

    # 2. Delete revisions (references pages)
    mochi.db.execute("""
        delete from revisions where page in (
            select id from pages where wiki=?
        )
    """, wiki_id)

    # 3. Delete pages
    mochi.db.execute("delete from pages where wiki=?", wiki_id)

    # 4. Delete redirects, and the moves a schema step recorded
    mochi.db.execute("delete from redirects where wiki=?", wiki_id)
    mochi.db.execute("delete from moves where wiki=?", wiki_id)

    # 5. Delete comments, and the attachments they own
    delete_wiki_comments(wiki_id)

    # A pull's record of what it has not named yet, and of what events named
    # meanwhile, on a replica.
    mochi.db.execute("delete from stale where wiki=?", wiki_id)
    mochi.db.execute("delete from fresh where wiki=?", wiki_id)

    # 6. Tell each replica the wiki is gone, so it keeps its copy read only
    # rather than pulling from a source that no longer answers, and drop its
    # record from the broadcast log. Sent as this entity, so before the entity
    # delete below.
    for r in mochi.db.rows("select id from replicas where wiki=?", wiki_id) or []:
        mochi.message.send({"from": wiki_id, "to": r["id"], "service": "wikis", "event": "deleted"}, {})
        mochi.broadcast.subscriber.remove(wiki_id, r["id"])
    mochi.db.execute("delete from replicas where wiki=?", wiki_id)

    # 7. Delete RSS tokens (core tokens too, not just the rss rows).
    rss_tokens_revoke(wiki_id)

    # 8. Delete wiki record
    mochi.db.execute("delete from wikis where id=?", wiki_id)

    # 9. Delete all attachments for this entity
    attachment_clear(wiki_id)

    # 10. Clear access rules
    mochi.access.clear.resource("wiki/" + wiki_id)

    # A replica tells its source to drop it. Must precede the entity delete: the
    # message is sent AS this entity, and the sender check and signature read
    # its key from the entities table.
    if wiki["source"]:
        registration_send(wiki["server"], {"from": wiki_id, "to": wiki["source"], "service": "wikis", "event": "unreplicate"}, {})

    # 11. Delete the entity from the entities table and directory
    mochi.entity.delete(wiki_id)

    return {"data": {"ok": True, "deleted": wiki_id}}

# Info endpoint for class context - returns list of wikis
def action_info_class(a):
    columns = """
        select w.id, w.name, w.home, w.source, w.created,
            (select count(*) from pages p where p.wiki=w.id and p.deleted=0) as pages,
            (select max(p.updated) from pages p where p.wiki=w.id and p.deleted=0) as updated
        from wikis w
    """
    if a.user and a.user.identity:
        # Logged-in owner sees all their wikis (owned + subscribed replicas)
        wikis_raw = mochi.db.rows(columns)
    else:
        # Anonymous callers run as the host owner, so list only locally-owned
        # wikis granting public view.
        # mochi.access.check(None, ...) directly - check_access() resolves the
        # thread-local owner and would pass.
        wikis_raw = mochi.db.rows(columns + " where w.source=''")
        wikis_raw = [w for w in wikis_raw if mochi.access.check(None, "wiki/" + w["id"], "view")]
    wikis = [dict(w, fingerprint=mochi.entity.fingerprint(w["id"])) for w in wikis_raw]
    return {"data": {"entity": False, "wikis": wikis}}

# Append a directory entry unless an entry with the same id is already in the
# list. Four copies of this loop used to sit inline in action_directory_search.
def result_add(results, entry):
    for existing in results:
        if existing.get("id") == entry.get("id"):
            return
    results.append(entry)

# Search directory for remote wikis
def action_directory_search(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    search = a.input("search", "").strip()
    if not search:
        return {"data": {"results": []}}

    results = []

    # Check if search term is an entity ID
    if mochi.text.valid(search, "entity"):
        entry = mochi.directory.get(search)
        if entry and entry.get("class") == "wiki":
            results.append(entry)

    # Check if search term is a fingerprint (with or without hyphens)
    fingerprint = search.replace("-", "")
    if mochi.text.valid(fingerprint, "fingerprint"):
        matches = mochi.directory.search("wiki", "", False, fingerprint=fingerprint)
        for entry in matches:
            result_add(results, entry)

    # Check if search term is a URL (e.g., https://example.com/wikis/ENTITY_ID or /wikis/FINGERPRINT)
    if search.startswith("http://") or search.startswith("https://"):
        url = search
        marker = "/" + mochi.app.url() + "/"
        if marker in url:
            parts = url.split(marker, 1)
            wiki_path = parts[1]
            # Path format: /wikis/ENTITY_ID or /wikis/FINGERPRINT/page
            wiki_id = wiki_path.split("/")[0] if "/" in wiki_path else wiki_path
            if "?" in wiki_id:
                wiki_id = wiki_id.split("?")[0]
            if "#" in wiki_id:
                wiki_id = wiki_id.split("#")[0]

            # Try as entity ID first
            if mochi.text.valid(wiki_id, "entity"):
                entry = mochi.directory.get(wiki_id)
                if entry and entry.get("class") == "wiki":
                    result_add(results, entry)
            # Try as fingerprint
            elif mochi.text.valid(wiki_id, "fingerprint"):
                matches = mochi.directory.search("wiki", "", False, fingerprint=wiki_id.replace("-", ""))
                for entry in matches:
                    result_add(results, entry)

    # Search by name
    name_results = mochi.directory.search("wiki", search, False)
    for entry in name_results:
        result_add(results, entry)

    return {"data": {"results": results}}

# Action: Get wiki recommendations
# Read the user's BCP 47 language tag, or "en" if unset / anonymous
def user_language(a):
    if not a.user:
        return "en"
    preference = a.user.preference.get("language")
    if not preference:
        return "en"
    return str(preference).strip().lower()

def action_recommendations(a):
    # Gather IDs of wikis the user already has (owned + subscribed)
    existing_ids = set()
    wikis = mochi.db.rows("select id, source from wikis")
    if wikis:
        for w in wikis:
            existing_ids.add(w["id"])
            if w["source"]:
                existing_ids.add(w["source"])

    # Recommendations from the service, cached for an hour
    items = recommendation_list("wiki", user_language(a))
    if items == None:
        return {"data": {"wikis": []}}

    recommendations = []

    # Get the server location from the recommendations entity so subscribers can reach the wikis
    rec_dir = mochi.directory.get(recommendation_entity)
    rec_server = ""
    if rec_dir:
        rec_server = rec_dir.get("location", "")

    for item in items:
        entity_id = item.get("entity", "")
        if entity_id and entity_id not in existing_ids:
            recommendations.append({
                "id": entity_id,
                "name": item.get("name", ""),
                "blurb": item.get("blurb", ""),
                "fingerprint": mochi.entity.fingerprint(entity_id),
                "server": rec_server,
            })
    return {"data": {"wikis": recommendations}}

# Info endpoint for entity context - returns wiki info
def action_info_entity(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.access_denied")
        return

    # Re-establish with the source if this replica has gone idle.
    maybe_resubscribe(a, wiki["id"])

    # Build permissions object (manage grants all permissions). `owner` is the
    # separate question of whether the caller owns the entity, which is what
    # comment delete authorises on - an editor, or a grantee of "manage", is not
    # the owner, so a client that reads "manage" as ownership offers Delete on
    # other people's comments and the server refuses every one of them.
    if a.user:
        can_manage = check_access(a, wiki["id"], "manage")
        # access-ok: inside the "if a.user" branch - an anonymous caller
        # takes the else branch below, which reports owner false.
        owner = True if mochi.entity.get(wiki["id"]) else False
        # On a replica the source's edit permission bounds manage too, so the
        # client hides the controls whose writes the source would refuse.
        editable = replica_editable(wiki["id"])
        permissions = {
            "view": can_manage or check_access(a, wiki["id"], "view"),
            "edit": editable and (can_manage or check_access(a, wiki["id"], "edit")),
            "delete": editable and (can_manage or check_access(a, wiki["id"], "delete")),
            "manage": can_manage,
            "owner": owner,
        }
    else:
        permissions = {"view": True, "edit": False, "delete": False, "manage": False, "owner": False}

    # Get fingerprint - with hyphens for display, without for URLs
    fp_url = mochi.entity.fingerprint(wiki["id"])
    fp = fp_url[:3] + "-" + fp_url[3:6] + "-" + fp_url[6:]

    # Add fingerprint to wiki object for URL generation, and the pages a schema
    # step moved off a reserved name, old name to new, which the clients send a
    # link in page text to.
    moves = {}
    for row in mochi.db.rows("select source, target from moves where wiki=?", wiki["id"]) or []:
        moves[row["source"]] = row["target"]
    wiki = dict(wiki, fingerprint=fp_url, moves=moves)

    # Also include all wikis for sidebar display
    # Add fingerprint (without hyphens) to each for shorter URLs
    columns = """
        select w.id, w.name, w.home, w.source, w.created,
            (select count(*) from pages p where p.wiki=w.id and p.deleted=0) as pages,
            (select max(p.updated) from pages p where p.wiki=w.id and p.deleted=0) as updated
        from wikis w
    """
    if a.user and a.user.identity:
        # Authenticated callers query their own database, so every row is
        # already one of their own wikis or replicas.
        wikis_raw = mochi.db.rows(columns)
    else:
        # Anonymous callers run as the entity owner, so list only locally-owned
        # wikis granting public view.
        # mochi.access.check(None, ...) directly, not check_access() - as in action_info_class.
        wikis_raw = mochi.db.rows(columns + " where w.source=''")
        wikis_raw = [w for w in wikis_raw if mochi.access.check(None, "wiki/" + w["id"], "view")]
    wikis = [dict(w, fingerprint=mochi.entity.fingerprint(w["id"])) for w in wikis_raw]

    return {"data": {"entity": True, "wiki": wiki, "wikis": wikis, "permissions": permissions, "fingerprint": fp}}

# View a page
def action_page(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.access_denied")
        return

    slug = a.input("page")
    if not slug:
        a.error.label(400, "errors.missing_page_parameter")
        return

    page = get_page(wiki["id"], slug)
    if not page:
        # A page deleted at this name is told to those who may edit it: its
        # history stays, and a revert from it restores the page.
        deleted = page_deleted(wiki["id"], slug) != None and check_access(a, wiki["id"], "edit")
        return {"data": {"error": "not_found", "page": slug, "deleted": deleted}}

    # Get tags for this page
    tags = mochi.db.rows("select tag from tags where page=?", page["id"])
    taglist = [t["tag"] for t in tags]

    # Find links to non-existent pages (for red link styling)
    missing_links = find_missing_links(wiki["id"], page["content"])

    # Comment count for this page: comments are kept by the page's id.
    comment_count = page_comment_count(wiki["id"], page["id"])

    return {"data": {
        "comments": {"count": comment_count},
        "page": {
            "id": page["id"],
            "slug": page["page"],
            "title": page["title"],
            "content": page["content"],
            "author": page["author"],
            "created": page["created"],
            "updated": page["updated"],
            "version": page["version"],
            "tags": taglist
        },
        "links": {"missing": missing_links}
    }}

# Edit a page (create or update)
def action_page_edit(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "edit"):
        a.error.label(403, "errors.access_denied")
        return

    slug = a.input("page")
    if not slug:
        a.error.label(400, "errors.missing_page_parameter")
        return
    problem = slug_problem(slug)
    if problem:
        a.error.label(400, problem, name=slug)
        return
    # The page this slug shows, as action_page reads it. Saving under a
    # redirect's source made a second page there that the redirect then hid.
    slug = canonical(wiki["id"], slug)

    title = a.input("title")
    content = a.input("content")
    comment = a.input("comment", "")

    if not title:
        a.error.label(400, "errors.title_is_required")
        return
    if text_length(title) > 255:
        a.error.label(400, "errors.title_too_long_max_255_characters")
        return
    # One line, no control character: the title is every feed's item title.
    if not mochi.text.valid(title, "line"):
        a.error.label(400, "errors.invalid_title")
        return

    if content == None:
        content = ""
    if len(content) > 1000000:
        a.error.label(400, "errors.content_too_long_max_1mb")
        return

    if text_length(comment) > 500:
        a.error.label(400, "errors.comment_too_long_max_500_characters")
        return
    if comment and not mochi.text.valid(comment, "line"):
        a.error.label(400, "errors.invalid_comment")
        return

    # The version the editor's text was made from, which a client from before
    # it was sent does not name. A save over a page that has moved on since
    # would write over the change it never saw.
    base = a.input("version", "")
    if base and not version_valid(base):
        a.error.label(400, "errors.invalid_version")
        return

    author = a.user.identity.id
    name = a.user.identity.name

    now = mochi.time.now()

    # The page is read and written in one transaction, which holds the write
    # lock from its start: the version the edit takes is one past the page's
    # as it stands under the lock, never one a replica's edit took meanwhile,
    # and the change goes out in that order (page_send).
    handle = mochi.db.transaction()
    existing = handle.row("select * from pages where wiki=? and page=?", wiki["id"], slug)
    if base and (not existing or existing["version"] != int(base)):
        handle.rollback()
        a.error.label(409, "errors.page_changed")
        return

    if existing:
        # An edit that changes neither the title nor the content is answered
        # with the page as it stands: no version, revision or event, as the
        # web editor skips such a save. A Save on an untouched editor
        # otherwise wrote an empty revision that every replica, the changes
        # list and the feeds then carried.
        if not existing["deleted"] and existing["title"] == title and existing["content"] == content:
            handle.rollback()
            return {"data": {"id": existing["id"], "slug": slug, "version": existing["version"], "created": False}}
        # What the edit was made from, which a replica's source checks
        # (base_current); read before the page moves on.
        base = page_base(existing["id"], existing["version"], handle)
        # Update existing page
        if existing["deleted"]:
            # Restore deleted page
            version = existing["version"] + 1
            handle.execute("update pages set title=?, content=?, author=?, updated=?, version=?, deleted=0 where id=?",
                title, content, author, now, version, existing["id"])
            revision = create_revision(existing["id"], title, content, author, name, version, comment, handle)
            # Notify: source broadcasts to replicas, replica notifies source
            event_data = {
                "id": existing["id"],
                "page": slug,
                "title": title,
                "content": content,
                "author": author,
                "name": name,
                "created": now,
                "version": version,
                "revision": revision,
                "comment": comment
            }
            page_send(wiki, handle, "page/create", event_data, base)
            return {"data": {"id": existing["id"], "slug": slug, "version": version, "created": False}}
        else:
            # Update page
            version = existing["version"] + 1
            handle.execute("update pages set title=?, content=?, author=?, updated=?, version=? where id=?",
                title, content, author, now, version, existing["id"])
            revision = create_revision(existing["id"], title, content, author, name, version, comment, handle)
            # Notify: source broadcasts to replicas, replica notifies source
            event_data = {
                "id": existing["id"],
                "page": slug,
                "title": title,
                "content": content,
                "author": author,
                "name": name,
                "updated": now,
                "version": version,
                "revision": revision,
                "comment": comment
            }
            page_send(wiki, handle, "page/update", event_data, base)
            return {"data": {"id": existing["id"], "slug": slug, "version": version, "created": False}}
    else:
        # Create new page
        id = mochi.uid()
        handle.execute("insert into pages (id, wiki, page, title, content, author, created, updated, version) values (?, ?, ?, ?, ?, ?, ?, ?, 1)",
            id, wiki["id"], slug, title, content, author, now, now)
        comments_adopt(handle, wiki["id"], id, slug)
        revision = create_revision(id, title, content, author, name, 1, comment, handle)
        # Notify: source broadcasts to replicas, replica notifies source
        event_data = {
            "id": id,
            "page": slug,
            "title": title,
            "content": content,
            "author": author,
            "name": name,
            "created": now,
            "version": 1,
            "revision": revision,
            "comment": comment
        }
        page_send(wiki, handle, "page/create", event_data, {"version": 0, "revision": ""})
        return {"data": {"id": id, "slug": slug, "version": 1, "created": True}}

# Create a new page (returns page slug for redirect)
def action_new(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "edit"):
        a.error.label(403, "errors.access_denied")
        return

    slug = a.input("slug")
    title = a.input("title")
    content = a.input("content", "")

    if not slug:
        a.error.label(400, "errors.slug_is_required")
        return
    problem = slug_problem(slug)
    if problem:
        a.error.label(400, problem, name=slug)
        return
    # As action_page_edit: a page made under a redirect's source is one no
    # read of that slug ever shows.
    slug = canonical(wiki["id"], slug)

    if not title:
        a.error.label(400, "errors.title_is_required")
        return
    if text_length(title) > 255:
        a.error.label(400, "errors.title_too_long_max_255_characters")
        return
    if not mochi.text.valid(title, "line"):
        a.error.label(400, "errors.invalid_title")
        return

    if len(content) > 1000000:
        a.error.label(400, "errors.content_too_long_max_1mb")
        return

    author = a.user.identity.id
    name = a.user.identity.name

    # Read and written in one transaction, as action_page_edit does.
    handle = mochi.db.transaction()

    # Check if page already exists
    existing = handle.row("select id, deleted, version from pages where wiki=? and page=?", wiki["id"], slug)
    if existing and not existing["deleted"]:
        handle.rollback()
        a.error.label(409, "errors.page_already_exists")
        return

    # Create or restore the page
    now = mochi.time.now()

    if existing and existing["deleted"]:
        # Restore deleted page with new content, from the tombstone held
        # (page_base)
        id = existing["id"]
        base = page_base(id, existing["version"], handle)
        version = existing["version"] + 1
        handle.execute("update pages set title=?, content=?, author=?, updated=?, version=?, deleted=0 where id=?",
            title, content, author, now, version, id)
        comment = system_comment("revisions.restored")
    else:
        # Create new page
        id = mochi.uid()
        base = {"version": 0, "revision": ""}
        version = 1
        handle.execute("insert into pages (id, wiki, page, title, content, author, created, updated, version) values (?, ?, ?, ?, ?, ?, ?, ?, 1)",
            id, wiki["id"], slug, title, content, author, now, now)
        comments_adopt(handle, wiki["id"], id, slug)
        comment = system_comment("revisions.created")
    revision = create_revision(id, title, content, author, name, version, comment, handle)

    # Notify: source broadcasts to replicas, replica notifies source
    event_data = {
        "id": id,
        "page": slug,
        "title": title,
        "content": content,
        "author": author,
        "name": name,
        "created": now,
        "version": version,
        "revision": revision,
        "comment": comment
    }
    page_send(wiki, handle, "page/create", event_data, base)

    return {"data": {"id": id, "slug": slug}}

# Whether a revision version parameter is usable. mochi.text.valid admits a
# leading sign, which int() accepts and the revision lookup would then miss
# silently, so exclude it here rather than relying on the query finding no row.
def version_valid(value):
    return value and mochi.text.valid(value, "integer") and not value.startswith("-")

# Parse and clamp limit/offset query parameters for paginated list actions
def pagination(a, default_limit=50):
    limit_input = a.input("limit")
    offset_input = a.input("offset")
    # isdigit() is not a safe guard for int(): it accepts Unicode digit forms
    # (Arabic-Indic, Devanagari) that int() then rejects, aborting the action
    # as a 500. The clamps below cover the sign this check admits.
    limit = int(limit_input) if limit_input != None and mochi.text.valid(str(limit_input), "integer") else default_limit
    offset = int(offset_input) if offset_input != None and mochi.text.valid(str(offset_input), "integer") else 0
    return min(max(limit, 1), 200), max(offset, 0)

# The place a list's next page starts, as the answer before named it in
# `next`: "<number>:<id>", the sort value and id of the last row it sent. A
# page read from there neither repeats a row nor skips one when rows are
# written meanwhile, as an offset does. Answers (None, True) when no cursor
# was sent and (None, False) when the one sent cannot be read.
def paging_cursor(a):
    value = a.input("cursor")
    if value == None:
        return None, True
    parts = str(value).split(":", 1)
    if len(parts) != 2 or not parts[1] or not mochi.text.valid(parts[0], "integer"):
        return None, False
    return (int(parts[0]), parts[1]), True

# The rows of a page read one past its limit, and the cursor of the page after
# it, None when no row remains: key names the sort value the cursor carries.
def paging_next(rows, limit, key):
    if len(rows) <= limit:
        return rows, None
    rows = rows[:limit]
    return rows, "%d:%s" % (rows[-1][key], rows[-1]["id"])

# Page history
def action_page_history(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.access_denied")
        return

    slug = a.input("page")
    if not slug:
        a.error.label(400, "errors.missing_page_parameter")
        return

    page = history_page(a, wiki["id"], slug)
    if not page:
        a.error.label(404, "errors.page_not_found")
        return

    limit, offset = pagination(a)
    place, readable = paging_cursor(a)
    if not readable:
        a.error.label(400, "errors.invalid_data")
        return

    total_row = mochi.db.row("select count(*) as cnt from revisions where page=?", page["id"])
    total = total_row["cnt"] if total_row else 0
    # One row past the page says whether another follows.
    if place:
        revisions = mochi.db.rows("select id, title, author, name, created, version, comment from revisions where page=? and (version<? or (version=? and id<?)) order by version desc, id desc limit ?", page["id"], place[0], place[0], place[1], limit + 1)
    else:
        revisions = mochi.db.rows("select id, title, author, name, created, version, comment from revisions where page=? order by version desc, id desc limit ? offset ?", page["id"], limit + 1, offset)
    revisions, following = paging_next(revisions, limit, "version")
    for r in revisions:
        r["comment"] = revision_comment(r["comment"])

    # Resolve author names - use stored name if available, else try to resolve
    for rev in revisions:
        if not rev["name"]:
            rev["name"] = author_name(rev["author"])

    # The page's own version, beside whether it is deleted: a delete takes a
    # version number and saves no revision, so the newest revision is not the
    # page's version on a deleted page, and a client that took it for one hid
    # the revert on the text the delete removed.
    return {"data": {"page": slug, "revisions": revisions, "total": total, "limit": limit, "offset": offset, "next": following, "version": page["version"], "deleted": page["deleted"] != 0}}

# View a specific revision
def action_page_revision(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.access_denied")
        return

    slug = a.input("page")
    version = a.input("version")

    if not slug:
        a.error.label(400, "errors.missing_page_parameter")
        return

    if not version_valid(version):
        a.error.label(400, "errors.missing_version_parameter")
        return

    page = history_page(a, wiki["id"], slug)
    if not page:
        a.error.label(404, "errors.page_not_found")
        return

    revision = mochi.db.row("select * from revisions where page=? and version=?", page["id"], int(version))
    if not revision:
        a.error.label(404, "errors.revision_not_found")
        return

    # Resolve author name from stored value or entity lookup
    stored_name = revision["name"] if revision["name"] else None
    resolved_name = stored_name or author_name(revision["author"])

    # The revision this one follows, which a comparison is made against. Not
    # version-1: a delete takes a version number and saves no revision.
    previous = mochi.db.row("select max(version) as version from revisions where page=? and version<?", page["id"], revision["version"])

    return {"data": {
        "page": slug,
        "revision": {
            "id": revision["id"],
            "title": revision["title"],
            "content": revision["content"],
            "author": revision["author"],
            "name": resolved_name,
            "created": revision["created"],
            "version": revision["version"],
            "comment": revision_comment(revision["comment"])
        },
        "version": {"current": page["version"], "previous": (previous["version"] if previous else None) or 0}
    }}

# Revert to a previous revision
def action_page_revert(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "edit"):
        a.error.label(403, "errors.access_denied")
        return

    slug = a.input("page")
    version = a.input("version")
    comment = a.input("comment", "")

    if not slug:
        a.error.label(400, "errors.missing_page_parameter")
        return

    # Same cap action_page_edit applies. The comment is a permanent revision row
    # and is replayed to every replica through history and RSS.
    if text_length(comment) > 500:
        a.error.label(400, "errors.comment_too_long_max_500_characters")
        return
    if comment and not mochi.text.valid(comment, "line"):
        a.error.label(400, "errors.invalid_comment")
        return

    if not version_valid(version):
        a.error.label(400, "errors.version_is_required")
        return

    # The page this slug shows, as action_page reads it: a revert at a
    # redirect's source restored a deleted page under it that the redirect hid.
    slug = canonical(wiki["id"], slug)

    # Read and written in one transaction, as action_page_edit does.
    handle = mochi.db.transaction()
    page = handle.row("select * from pages where wiki=? and page=?", wiki["id"], slug)
    if not page:
        handle.rollback()
        a.error.label(404, "errors.page_not_found")
        return

    target = handle.row("select * from revisions where page=? and version=?", page["id"], int(version))
    if not target:
        handle.rollback()
        a.error.label(404, "errors.revision_not_found")
        return

    # Create new version with content from old revision
    now = mochi.time.now()
    author = a.user.identity.id
    name = a.user.identity.name
    newversion = page["version"] + 1

    if not comment:
        comment = system_comment("revisions.reverted", version=version)

    base = page_base(page["id"], page["version"], handle)
    handle.execute("update pages set title=?, content=?, author=?, updated=?, version=?, deleted=0 where id=?",
        target["title"], target["content"], author, now, newversion, page["id"])
    revision = create_revision(page["id"], target["title"], target["content"], author, name, newversion, comment, handle)

    # Notify: source broadcasts to replicas, replica notifies source
    event_data = {
        "id": page["id"],
        "page": slug,
        "title": target["title"],
        "content": target["content"],
        "author": author,
        "name": name,
        "updated": now,
        "version": newversion,
        "revision": revision,
        "comment": comment
    }
    # A revert restores a soft-deleted page locally (deleted=0 above), but
    # event_page_update's statement never clears the flag, so peers applied the
    # content and version to a row that stayed hidden - visible on one host and
    # gone everywhere else. page/create does clear it, which is why
    # action_page_edit's restore path sends that instead.
    event = "page/update"
    if page["deleted"]:
        event = "page/create"
        event_data["created"] = now
    page_send(wiki, handle, event, event_data, base)

    return {"data": {"slug": slug, "version": newversion, "reverted": {"from": int(version)}}}

# Delete a page (soft delete)
def action_page_delete(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "delete"):
        a.error.label(403, "errors.access_denied")
        return

    slug = a.input("page")
    if not slug:
        a.error.label(400, "errors.missing_page_parameter")
        return

    # The page this slug shows, as action_page reads it, so a delete at a
    # redirect's source removes the page the reader confirmed.
    slug = canonical(wiki["id"], slug)

    # Read and written in one transaction, as action_page_edit does.
    handle = mochi.db.transaction()
    page = handle.row("select * from pages where wiki=? and page=? and deleted=0", wiki["id"], slug)
    if not page:
        handle.rollback()
        a.error.label(404, "errors.page_not_found")
        return

    now = mochi.time.now()
    version = page["version"] + 1

    base = page_base(page["id"], page["version"], handle)
    handle.execute("update pages set deleted=?, version=? where id=?", now, version, page["id"])

    # Notify: source broadcasts to replicas, replica notifies source
    event_data = {
        "id": page["id"],
        "deleted": now,
        "version": version
    }
    page_send(wiki, handle, "page/delete", event_data, base)

    return {"data": {"ok": True, "slug": slug}}

# Rename a page (and optionally child pages)
def action_page_rename(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "edit"):
        a.error.label(403, "errors.access_denied")
        return

    old_slug = a.input("page")
    new_slug = a.input("slug")
    create_redirects = a.input("redirects", "false") == "true"

    if not old_slug:
        a.error.label(400, "errors.missing_page_parameter")
        return

    if not new_slug:
        a.error.label(400, "errors.new_slug_is_required")
        return

    # Validate new slug
    problem = slug_problem(new_slug)
    if problem:
        a.error.label(400, problem, name=new_slug)
        return

    # Can't rename to itself
    if old_slug == new_slug:
        a.error.label(400, "errors.slug_unchanged")
        return

    source = wiki.get("source")
    author = a.user.identity.id
    name = a.user.identity.name
    now = mochi.time.now()

    # Get the page to rename
    page = mochi.db.row("select * from pages where wiki=? and page=? and deleted=0", wiki["id"], old_slug)
    if not page:
        a.error.label(404, "errors.page_not_found")
        return

    # Check the new slug is free. pages_wiki_page is a full unique index over
    # (wiki, page) and covers soft-deleted rows, so a tombstone still holds its
    # slug: filtering deleted=0 here let the check pass and the update below
    # abort on the constraint as a raw 500, with any children already renamed.
    existing = mochi.db.row("select 1 from pages where wiki=? and page=?", wiki["id"], new_slug)
    if existing:
        a.error.label(400, "errors.a_page_with_this_slug_already_exists")
        return

    # The page alone: a slug holds no "/", on any path, so no page sits under
    # another.
    pages_to_rename = [{"page": page, "old_slug": old_slug, "new_slug": new_slug}]

    # A new name that is a redirect's source already leads to a page, and a
    # page renamed there is one no read of the name shows. Renaming a page back
    # to a name it left is the exception: that redirect leads to the page
    # itself, and goes with the rename.
    dropped = []
    for item in pages_to_rename:
        redirect = mochi.db.row("select target from redirects where wiki=? and source=?", wiki["id"], item["new_slug"])
        if not redirect:
            continue
        if redirect["target"] != item["old_slug"]:
            a.error.label(400, "errors.page_name_redirects", name=item["new_slug"])
            return
        dropped.append(item["new_slug"])

    for slug in dropped:
        mochi.db.execute("delete from redirects where wiki=? and source=?", wiki["id"], slug)
        if source:
            source_send(wiki, "redirect/delete", {"source": slug})
        else:
            broadcast_event(wiki["id"], "redirect/delete", {"source": slug})

    # Rename all pages, each read again and written in a transaction of its
    # own, as action_page_edit does, so it takes the next of the versions it
    # holds then, with the text it holds then.
    renamed = []
    for item in pages_to_rename:
        o = item["old_slug"]
        n = item["new_slug"]
        handle = mochi.db.transaction()
        p = handle.row("select * from pages where id=?", item["page"]["id"])
        if not p:
            handle.rollback()
            continue
        new_version = p["version"] + 1

        base = page_base(p["id"], p["version"], handle)
        handle.execute("update pages set page=?, version=?, updated=? where id=?", n, new_version, now, p["id"])
        comments_adopt(handle, wiki["id"], p["id"], n)
        comment = system_comment("revisions.renamed", old=o)
        revision = create_revision(p["id"], p["title"], p["content"], author, name, new_version, comment, handle)
        renamed.append({"old": o, "new": n})
        # Redirects to the old name follow the page, in the same change: one
        # left on it would lead to a name no page holds, and get_page follows
        # a single redirect.
        retargeted = [r["source"] for r in (handle.rows("select source from redirects where wiki=? and target=?", wiki["id"], o) or [])]
        handle.execute("update redirects set target=? where wiki=? and target=?", n, wiki["id"], o)
        # The wiki's home follows its page, or the wiki would land on a name
        # no page holds.
        home = wiki.get("home") == o
        if home:
            handle.execute("update wikis set home=? where id=?", n, wiki["id"])

        # Broadcast page update
        event_data = {
            "id": p["id"],
            "page": n,
            "title": p["title"],
            "content": p["content"],
            "author": author,
            "name": name,
            "updated": now,
            "version": new_version,
            "revision": revision,
            "comment": comment
        }
        page_send(wiki, handle, "page/update", event_data, base)
        for target in retargeted:
            retarget_data = {"source": target, "target": n, "created": now}
            if source:
                source_send(wiki, "redirect/set", retarget_data)
            else:
                broadcast_event(wiki["id"], "redirect/set", retarget_data)
        # Settings are the source's (action_settings_set): a replica's home is
        # its own, and goes no further.
        if home and not source:
            broadcast_event(wiki["id"], "setting/set", {"name": "home", "value": n})

        # Create redirect if requested, once the page is at the name it leads
        # to: a peer takes a redirect only to a page it holds there.
        if create_redirects:
            mochi.db.execute("replace into redirects (wiki, source, target, created) values (?, ?, ?, ?)", wiki["id"], o, n, now)
            redirect_data = {"source": o, "target": n, "created": now}
            if source:
                source_send(wiki, "redirect/set", redirect_data)
            else:
                broadcast_event(wiki["id"], "redirect/set", redirect_data)

    # Update links in other pages
    # Build a map of old -> new slugs for replacement
    slug_map = {}
    renamed_ids = []
    for item in pages_to_rename:
        slug_map[item["old_slug"]] = item["new_slug"]
        renamed_ids.append(item["page"]["id"])

    updated_links = 0
    for old, new in slug_map.items():
        # Find pages containing links to this old slug
        pattern = "](" + old + ")"
        pages_with_links = mochi.db.rows("select * from pages where wiki=? and deleted=0 and content like ?", wiki["id"], "%" + pattern + "%")

        for found in pages_with_links:
            # Skip pages we already renamed (they might link to themselves)
            if found["id"] in renamed_ids:
                continue

            # Each page read again and written in a transaction of its own, as
            # for the renamed pages above.
            handle = mochi.db.transaction()
            p = handle.row("select * from pages where id=? and deleted=0", found["id"])
            if not p:
                handle.rollback()
                continue

            # Replace links in content
            new_content = p["content"].replace(pattern, "](" + new + ")")
            if new_content == p["content"]:
                handle.rollback()
                continue
            new_version = p["version"] + 1
            base = page_base(p["id"], p["version"], handle)
            handle.execute("update pages set content=?, version=?, updated=?, author=? where id=?",
                new_content, new_version, now, author, p["id"])
            comment = system_comment("revisions.links", old=old, new=new)
            revision = create_revision(p["id"], p["title"], new_content, author, name, new_version, comment, handle)
            updated_links += 1

            # Broadcast update
            event_data = {
                "id": p["id"],
                "page": p["page"],
                "title": p["title"],
                "content": new_content,
                "author": author,
                "name": name,
                "updated": now,
                "version": new_version,
                "revision": revision,
                "comment": comment
            }
            page_send(wiki, handle, "page/update", event_data, base)

    return {"data": {"renamed": renamed, "links": {"updated": updated_links}}}

# Add a tag to a page
def action_tag_add(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "edit"):
        a.error.label(403, "errors.access_denied")
        return

    slug = a.input("page")
    tag = a.input("tag")

    if not slug:
        a.error.label(400, "errors.missing_page_parameter")
        return

    if not tag:
        a.error.label(400, "errors.tag_is_required")
        return

    # Normalize tag (lowercase, trim)
    tag = tag.lower().strip()
    if not tag:
        a.error.label(400, "errors.tag_is_required")
        return
    problem = tag_problem(tag)
    if problem:
        a.error.label(400, problem)
        return

    page = mochi.db.row("select id from pages where wiki=? and page=? and deleted=0", wiki["id"], slug)
    if not page:
        a.error.label(404, "errors.page_not_found")
        return

    # Check if tag already exists
    existing = mochi.db.row("select 1 from tags where page=? and tag=?", page["id"], tag)
    if existing:
        return {"data": {"ok": True, "added": False}}

    mochi.db.execute("insert into tags (page, tag) values (?, ?)", page["id"], tag)

    # Send tag/add event: replica notifies source, owner broadcasts to replicas
    event_data = {"page": page["id"], "tag": tag}
    source = wiki.get("source")
    if source:
        source_send(wiki, "tag/add", event_data)
    else:
        broadcast_event(wiki["id"], "tag/add", event_data)

    return {"data": {"ok": True, "added": True}}

# Remove a tag from a page
def action_tag_remove(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "edit"):
        a.error.label(403, "errors.access_denied")
        return

    slug = a.input("page")
    tag = a.input("tag")

    if not slug:
        a.error.label(400, "errors.missing_page_parameter")
        return

    if not tag:
        a.error.label(400, "errors.tag_is_required")
        return

    tag = tag.lower().strip()

    page = mochi.db.row("select id from pages where wiki=? and page=? and deleted=0", wiki["id"], slug)
    if not page:
        a.error.label(404, "errors.page_not_found")
        return

    mochi.db.execute("delete from tags where page=? and tag=?", page["id"], tag)

    # Send tag/remove event: replica notifies source, owner broadcasts to replicas
    event_data = {"page": page["id"], "tag": tag}
    source = wiki.get("source")
    if source:
        source_send(wiki, "tag/remove", event_data)
    else:
        broadcast_event(wiki["id"], "tag/remove", event_data)

    return {"data": {"ok": True}}

# List all tags in the wiki
def action_tags(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.access_denied")
        return

    tags = mochi.db.rows("""
        select t.tag, count(*) as count
        from tags t
        join pages p on p.id=t.page
        where p.wiki=? and p.deleted=0
        group by t.tag
        order by count desc, t.tag asc
    """, wiki["id"])
    return {"data": {"tags": tags}}

# List pages with a specific tag
def action_tag_pages(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.access_denied")
        return

    tag = a.input("tag")

    if not tag:
        a.error.label(400, "errors.missing_tag_parameter")
        return

    tag = tag.lower().strip()

    pages = mochi.db.rows("""
        select p.page, p.title, p.updated
        from pages p
        join tags t on t.page=p.id
        where p.wiki=? and t.tag=? and p.deleted=0
        order by p.updated desc
    """, wiki["id"], tag)

    return {"data": {"tag": tag, "pages": pages}}

# Recent changes across the wiki
def action_changes(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.access_denied")
        return

    limit, offset = pagination(a)
    place, readable = paging_cursor(a)
    if not readable:
        a.error.label(400, "errors.invalid_data")
        return

    total_row = mochi.db.row("select count(*) as cnt from revisions r join pages p on p.id=r.page where p.wiki=? and p.deleted=0", wiki["id"])
    total = total_row["cnt"] if total_row else 0

    # Get recent revisions with page info, one row past the page to say
    # whether another follows
    if place:
        changes = mochi.db.rows("""
            select r.id, r.title, r.author, r.name, r.created, r.version, r.comment,
                   p.page as slug
            from revisions r
            join pages p on p.id=r.page
            where p.wiki=? and p.deleted=0 and (r.created<? or (r.created=? and r.id<?))
            order by r.created desc, r.id desc
            limit ?
        """, wiki["id"], place[0], place[0], place[1], limit + 1)
    else:
        changes = mochi.db.rows("""
            select r.id, r.title, r.author, r.name, r.created, r.version, r.comment,
                   p.page as slug
            from revisions r
            join pages p on p.id=r.page
            where p.wiki=? and p.deleted=0
            order by r.created desc, r.id desc
            limit ? offset ?
        """, wiki["id"], limit + 1, offset)
    changes, following = paging_next(changes, limit, "created")

    # Resolve author names where not stored, and render system comments in the
    # reader's language, as page history does
    for change in changes:
        if not change["name"]:
            change["name"] = author_name(change["author"])
        change["comment"] = revision_comment(change["comment"])

    return {"data": {"changes": changes, "total": total, "limit": limit, "offset": offset, "next": following}}

# The one or two column choice for comparing versions, a preference of the
# person rather than of a wiki: projects and repositories read and write the
# same one, so it follows them between apps and devices.
diff_styles = ("unified", "split")

def action_diff_preference_get(a):
    style = a.user.preference.get("diff_view") if a.user else None
    return {"data": {"style": style if style in diff_styles else "unified"}}

def action_diff_preference_set(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return
    style = a.input("style", "")
    if style not in diff_styles:
        a.error.label(400, "errors.invalid_style")
        return
    a.user.preference.set("diff_view", style)
    return {"data": {"style": style}}

# Create or update a redirect
def action_redirect_set(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "edit"):
        a.error.label(403, "errors.access_denied")
        return

    source = a.input("source")
    target = a.input("target")

    if not source:
        a.error.label(400, "errors.source_is_required")
        return

    if not target:
        a.error.label(400, "errors.target_is_required")
        return

    # Trim only. Slugs are case-sensitive (slug_problem accepts uppercase), so
    # lowercasing here refused a redirect to any page with an uppercase letter
    # and left a mixed-case source uncoverable.
    source = source.strip()
    target = target.strip()

    # A redirect source resolves as a page slug (get_page follows a redirect
    # where no live page holds the slug), so it takes the page slug rules,
    # not just a length cap -
    # "javascript:alert(1)" is settable with edit access otherwise.
    problem = slug_problem(source)
    if problem:
        a.error.label(400, problem, name=source)
        return

    if text_length(target) > 100:
        a.error.label(400, "errors.target_too_long_max_100_characters")
        return

    if source == target:
        a.error.label(400, "errors.source_target_same")
        return

    # Check if target page exists
    targetpage = mochi.db.row("select id from pages where wiki=? and page=? and deleted=0", wiki["id"], target)
    if not targetpage:
        a.error.label(400, "errors.target_page_does_not_exist")
        return

    # Check if source conflicts with an existing page
    sourcepage = mochi.db.row("select id from pages where wiki=? and page=? and deleted=0", wiki["id"], source)
    if sourcepage:
        a.error.label(400, "errors.cannot_redirect_a_page_with_this_slug_already_exists")
        return

    now = mochi.time.now()
    mochi.db.execute("replace into redirects (wiki, source, target, created) values (?, ?, ?, ?)", wiki["id"], source, target, now)

    # A source broadcasts to its replicas; a replica sends upstream, by the peer
    # it joined through as every other upstream change goes, and the source
    # re-broadcasts.
    event_data = {"source": source, "target": target, "created": now}
    if wiki.get("source"):
        source_send(wiki, "redirect/set", event_data)
    else:
        broadcast_event(wiki["id"], "redirect/set", event_data)

    return {"data": {"ok": True}}

# Delete a redirect
def action_redirect_delete(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "edit"):
        a.error.label(403, "errors.access_denied")
        return

    source = a.input("source")

    if not source:
        a.error.label(400, "errors.source_is_required")
        return

    source = source.strip()
    mochi.db.execute("delete from redirects where wiki=? and source=?", wiki["id"], source)

    # Same routing as action_redirect_set.
    if wiki.get("source"):
        source_send(wiki, "redirect/delete", {"source": source})
    else:
        broadcast_event(wiki["id"], "redirect/delete", {"source": source})

    return {"data": {"ok": True}}

# List all redirects
def action_redirects(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.access_denied")
        return

    # No ORDER BY on `source`: it is a user-facing slug, so accents and locale
    # are the consumer's job (naturalCompare in the web). The tag list keeps its
    # `order by count desc, t.tag asc` because there the name is only the
    # tiebreaker within an equal count - the sort itself is intrinsic.
    redirects = mochi.db.rows("select source, target, created from redirects where wiki=?", wiki["id"])
    return {"data": {"redirects": redirects}}

# View wiki settings
def action_settings(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "manage"):
        a.error.label(403, "errors.access_denied")
        return

    # The source is shown by name: its own, as the directory gives it, else
    # the name the replica took from it when joining.
    source = wiki.get("source", "")
    named = (author_name(source) or wiki["name"]) if source else ""
    return {"data": {"settings": {"home": wiki["home"], "source": source, "name": named, "gone": wiki.get("gone", 0) == 1}}}

# Update a wiki setting
def action_settings_set(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "manage"):
        a.error.label(403, "errors.access_denied")
        return

    name = a.input("name")
    value = a.input("value")

    if not name:
        a.error.label(400, "errors.setting_name_is_required")
        return

    if value == None:
        a.error.label(400, "errors.setting_value_is_required")
        return

    # Only allow known settings
    if name == "home":
        if not value:
            a.error.label(400, "errors.home_page_is_required")
            return
        # Exactly the page-slug rules: a home no page can have 404s the landing
        # page permanently, and a reserved one ("delete") destroys the wiki when
        # opened. Nothing consumes a multi-segment home.
        problem = slug_problem(value)
        if problem:
            a.error.label(400, problem, name=value)
            return
        mochi.db.execute("update wikis set home=? where id=?", value, wiki["id"])
    else:
        a.error.label(400, "errors.unknown_setting", name=name)
        return

    # Settings are source-owned: event_setting_set requires "manage", which is
    # never grantable, so there is no upstream route. A replica's home change is
    # a local preference; broadcast_event is a no-op there.
    if not wiki.get("source"):
        broadcast_event(wiki["id"], "setting/set", {"name": name, "value": value})

    return {"data": {"ok": True}}

# Rename a wiki
def action_rename(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "manage"):
        a.error.label(403, "errors.access_denied")
        return

    name = a.input("name")
    if not name or not mochi.text.valid(name, "name"):
        a.error.label(400, "errors.invalid_name")
        return

    if text_length(name) > 100:
        a.error.label(400, "errors.name_is_too_long_max_100_characters")
        return

    # Update entity (handles directory, network publishing)
    mochi.entity.update(wiki["id"], name=name)

    # Update local database
    mochi.db.execute("update wikis set name=? where id=?", name, wiki["id"])

    # Rename is source-only: event_rename resolves its target by `source=?`, so
    # an upstream send from a replica matches nothing. A replica's rename is a
    # local label; broadcast_event is a no-op there.
    if not wiki.get("source"):
        broadcast_event(wiki["id"], "rename", {"name": name})

    return {"data": {"success": True}}

# REPLICAS

# List replicas for a source wiki
def action_replicas(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "manage"):
        a.error.label(403, "errors.access_denied")
        return

    # Only source wikis have replicas
    if wiki.get("source"):
        return {"data": {"replicas": []}}

    replicas = mochi.db.rows("select id, name, subscribed, seen, synced from replicas where wiki=?", wiki["id"])

    # Look up current names from directory to avoid stale names
    for r in replicas:
        info = mochi.directory.get(r["id"])
        if info and info.get("name"):
            r["name"] = info["name"]

    return {"data": {"replicas": replicas}}

# Remove a replica
def action_replica_remove(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "manage"):
        a.error.label(403, "errors.access_denied")
        return

    replica_id = a.input("replica")
    if not replica_id:
        a.error.label(400, "errors.replica_id_is_required")
        return

    # Removing a replica removes the replica: its row and its broadcast replay
    # record. The access rules naming the person stay as the access actions
    # wrote them - revoking them deleted a "none" too, so removing a blocked
    # reader's replica unblocked them.
    mochi.db.execute("delete from replicas where wiki=? and id=?", wiki["id"], replica_id)
    mochi.broadcast.subscriber.remove(wiki["id"], replica_id)

    return {"data": {"ok": True}}

# Unsubscribe from a wiki (replica action - removes the local replica)
def action_unsubscribe(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    if not a.input("wiki"):
        a.error.label(400, "errors.wiki_id_is_required")
        return

    # Looked up first, as every other wiki action is: authorising the raw
    # route segment asked core about whatever it held, and core raises on a
    # value that is no entity id.
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return
    wiki_id = wiki["id"]

    if not check_access(a, wiki_id, "manage"):
        a.error.label(403, "errors.access_denied")
        return

    # Cannot unsubscribe from own wiki
    if wiki["source"] == "":
        a.error.label(400, "errors.cannot_unsubscribe_own_wiki")
        return

    # Delete all local data for this wiki
    mochi.db.execute("delete from tags where page in (select id from pages where wiki=?)", wiki_id)
    mochi.db.execute("delete from revisions where page in (select id from pages where wiki=?)", wiki_id)
    mochi.db.execute("delete from pages where wiki=?", wiki_id)
    mochi.db.execute("delete from redirects where wiki=?", wiki_id)
    mochi.db.execute("delete from moves where wiki=?", wiki_id)
    delete_wiki_comments(wiki_id)
    mochi.db.execute("delete from stale where wiki=?", wiki_id)
    mochi.db.execute("delete from fresh where wiki=?", wiki_id)
    mochi.db.execute("delete from replicas where wiki=?", wiki_id)
    rss_tokens_revoke(wiki_id)
    mochi.db.execute("delete from wikis where id=?", wiki_id)

    # Must precede mochi.entity.delete: the message is sent AS this entity, and
    # the sender check and signature read its key from the entities table -
    # after the delete it goes out unsigned.
    registration_send(wiki["server"],
        {"from": wiki["id"], "to": wiki["source"], "service": "wikis", "event": "unreplicate"},
        {})

    # Clean up attachments, access rules, and entity registration
    attachment_clear(wiki_id)
    mochi.access.clear.resource("wiki/" + wiki_id)
    mochi.entity.delete(wiki_id)

    return {"data": {"ok": True}}

# ACCESS CONTROL

# List access rules for the wiki
def action_access_list(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "manage"):
        a.error.label(403, "errors.access_denied")
        return

    # Get owner - if we own this entity, use current user's info
    owner = None
    if mochi.entity.get(wiki["id"]):
        # Current user is the owner
        if a.user and a.user.identity:
            owner = {"id": a.user.identity.id, "name": a.user.identity.name}

    resource = "wiki/" + wiki["id"]
    rules = access_fold(mochi.access.list.resource(resource))

    # Resolve names for rules and mark owner
    filtered_rules = []
    for rule in rules:
        subject = rule.get("subject", "")
        # Mark owner rules
        if owner and subject == owner.get("id"):
            rule["owner"] = True
        # Skip legacy #administrator rules
        if subject == "#administrator":
            continue
        # Resolve names for non-special subjects
        if subject and subject not in ("*", "+") and not subject.startswith("#"):
            if subject.startswith("@"):
                # Look up group name
                group_id = subject[1:]  # Remove @ prefix
                group = mochi.group.get(group_id)
                if group:
                    rule["name"] = group.get("name", group_id)
            elif mochi.text.valid(subject, "entity"):
                # Try directory first (for user identities), then local entities
                entry = mochi.directory.get(subject)
                if entry:
                    rule["name"] = entry.get("name", "")
                else:
                    entity = mochi.entity.info(subject)
                    if entity:
                        rule["name"] = entity.get("name", "")
        filtered_rules.append(rule)

    return {"data": {"rules": filtered_rules}}

# Set access level for a subject
# Levels: "edit" (can edit, delete, view), "view" (can view only), "none" (explicitly blocked)
# This revokes any existing rules for the subject first, then sets the new level.
def action_access_set(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "manage"):
        a.error.label(403, "errors.access_denied")
        return

    subject = a.input("subject")
    level = a.input("level")

    if not subject:
        a.error.label(400, "errors.user_or_group_required")
        return
    if len(subject) > 255:
        a.error.label(400, "errors.subject_too_long")
        return

    if not level:
        a.error.label(400, "errors.level_is_required")
        return

    if level not in ["view", "edit", "none"]:
        a.error.label(400, "errors.invalid_level")
        return

    resource = "wiki/" + wiki["id"]
    granter = a.user.identity.id

    # The level as a ceiling: view allows view and denies edit, edit allows
    # both, none denies both. A specific rule then overrides a broader one
    # either way, which is what the three labels promise.
    access_ceiling(subject, resource, level, granter)

    # A level of "none", or replacing a broader rule, narrows access.
    replicas_revalidate(wiki["id"])

    return {"data": {"success": True}}

# Revoke all access from a subject (remove from access list entirely)
def action_access_revoke(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "manage"):
        a.error.label(403, "errors.access_denied")
        return

    subject = a.input("subject")

    if not subject:
        a.error.label(400, "errors.user_or_group_required")
        return
    if len(subject) > 255:
        a.error.label(400, "errors.subject_too_long")
        return

    resource = "wiki/" + wiki["id"]

    # Revoke all rules for this subject (including wildcard)
    for op in ACCESS_LEVELS + ["*"]:
        mochi.access.revoke(subject, resource, op)

    replicas_revalidate(wiki["id"])

    return {"data": {"success": True}}

# Search pages by title and content
def action_search(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.access_denied")
        return

    query = a.input("q", "")

    if not query or len(query.strip()) == 0:
        return {"data": {"query": "", "results": []}}

    query = query.strip()

    # SQLite refuses a LIKE pattern over SQLITE_MAX_LIKE_PATTERN_LENGTH, which
    # surfaced here as a raw 500 on a route anonymous callers can reach; below
    # that the scan costs pattern x content across every page of the wiki.
    if text_length(query) > 200:
        a.error.label(400, "errors.query_too_long")
        return

    # Use LIKE for simple search (SQLite FTS could be added later for better performance)
    escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    pattern = "%" + escaped + "%"

    results = mochi.db.rows("""
        select page, title, substr(content, 1, 200) as excerpt, updated
        from pages
        where wiki=? and deleted=0 and (title like ? escape '\\' or content like ? escape '\\')
        order by
            case when title like ? escape '\\' then 0 else 1 end,
            updated desc
        limit 50
    """, wiki["id"], pattern, pattern, pattern)

    return {"data": {"query": query, "results": results}}

# EVENT HANDLERS

# Helper: who an inbound page event is attributed to. Authorship on the wire is
# a claim, not a fact: nothing binds `author` to the sender, and it drives the
# resolved display name (action_page_revisions) and the proxied person avatar
# (action_revision_asset), so honouring it is impersonation.
#
# On a REPLICA the sender is our source, which is the authority for its own wiki
# and relays edits written by many people - its attribution stands. On a SOURCE
# the sender is a registered replica: attribute to the identity it proved when
# it registered, falling back to the replica entity for a registration predating
# that binding. Returns the author and the display name to store: the claim's
# on a replica; on a source the name the directory gives the identity it
# derived, never the replica's claim, so its history, its rebroadcast and the
# notification name the person, and "" where the directory names nobody.
def event_author(wikirow, wiki, sender, claim, name):
    if wikirow.get("source"):
        return claim, name
    row = mochi.db.row("select identity from replicas where wiki=? and id=?", wiki, sender)
    if row and row["identity"]:
        return row["identity"], author_name(row["identity"])
    return sender, ""

# author_label(name) -> string: the author a notification names: their name,
# else a translated "Someone", never part of an entity id.
def author_label(name):
    return name or mochi.app.label("notifications.someone")

# Receive page/create event
def event_page_create(e):
    wiki = e.header("to")
    if not wiki:
        return

    # Ensure wiki exists in database
    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    id = e.content("id")
    page = e.content("page")
    title = content_text(e, "title")
    content = content_text(e, "content")
    if content == None:
        content = ""
    author = e.content("author")
    created = content_number(e, "created", 0)
    version = e.content("version")
    name = e.content("name") or ""

    # Validate required fields. The id is the peer's, so it is held to what a
    # sync cursor can carry, or no replica could page past it.
    if not id or not page or not title or not author or not created or not version:
        return
    if not sync_identifier(id):
        return

    # Same length caps as action_page_edit. Each event is a fresh revision row
    # (and a fresh page id skips the version gate), so an unbounded field here
    # is permanent storage per event.
    if text_length(title) > 255 or (content and len(content) > 1000000):
        return
    if name and not mochi.text.valid(name, "name"):
        return

    author, name = event_author(wikirow, wiki, sender, author, name)
    # A source's claim stands on its replicas, but it is shown through
    # mochi.entity.name, which raises on anything else.
    if not mochi.text.valid(author, "entity"):
        return

    # Same slug rules as the local actions: a remote peer must not be able to
    # plant a page whose name shadows or escapes a route on our side.
    if slug_problem(page):
        return

    if not valid_version(version):
        return

    # Validate timestamp is within reasonable range (not more than 1 day in future or 1 year in past)
    now = mochi.time.now()
    if created > now + 86400 or created < now - 31536000:
        return

    # The page is read and written in one transaction, which holds the write
    # lock from its start: on a source the version this event takes is one
    # past the page's under the lock, so two changes at once take two
    # versions, and the fan-out goes as it commits, in the order they took
    # them (broadcast_event).
    handle = mochi.db.transaction()
    existing = handle.row("select * from pages where id=?", id)

    # The page id is a global uid; refuse to touch one that already belongs to a
    # different wiki - a colliding id must never overwrite/reassign another
    # wiki's page in this per-user DB.
    if existing and existing["wiki"] != wiki:
        handle.rollback()
        return

    if page_clash(handle, wiki, id, page) or redirect_clash(handle, wiki, page, existing):
        handle.rollback()
        clash_answer(e, wikirow, wiki, sender)
        return

    # The revision a replica's edit carries is held here once the edit is: on
    # a source a second delivery of it changes nothing, and on a replica it is
    # the source's echo of the replica's own edit, applied without a
    # notification.
    claimed = e.content("revision")
    held = revision_held(handle, id, claimed, title, content)
    replica = wikirow.get("source")
    if held and not replica:
        handle.rollback()
        return
    # A source takes a replica's change only where it still holds the page
    # the change was made from.
    if not replica and not base_current(handle, e, existing):
        handle.rollback()
        replica_refuse(e, wiki, sender, "version")
        return
    version = page_version(wikirow, existing, version)
    if not replica:
        created = now

    if existing:
        # Update existing page (may be restoring a deleted page)
        handle.execute("update pages set page=?, title=?, content=?, author=?, created=?, updated=?, version=?, deleted=0 where id=?",
            page, title, content, author, created, created, version, id)
    else:
        handle.execute("insert into pages (id, wiki, page, title, content, author, created, updated, version) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            id, wiki, page, title, content, author, created, created, version)
    comments_adopt(handle, wiki, id, page)

    # Create revision record with author name
    if replica:
        revision_adopt(handle, id, version, claimed)
    revision, comment = event_revision(e, handle.row, id, version)
    handle.execute("insert or ignore into revisions (id, page, content, title, author, name, created, version, comment) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        revision, id, content, title, author, name, created, version, comment)

    if replica:
        pull_touch(handle, wiki, "pages", id)
        pull_keep(handle, wiki, "revisions", revision)
    elif sender:
        # A source sends what it stored to every replica, the sender too.
        broadcast_event(wiki, "page/create", {
            "id": id,
            "page": page,
            "title": title,
            "content": content,
            "author": author,
            "name": name,
            "created": created,
            "version": version,
            "revision": revision,
            "comment": comment
        }, handle)
    handle.commit()

    # Notify subscribers about new pages by other people. The P2P event
    # handler only fires for remote actions — the local user's own page
    # creates go through the action handler directly, and the source's echo
    # of one made here is held already.
    if author and not held:
        wiki_name = wikirow.get("name") or ""
        notify_title = mochi.app.label("notifications.page_create.title", page=title, wiki=wiki_name)
        notify_body = mochi.app.label("notifications.page_create.body", author=author_label(name))
        notify("page/create", id, notify_title, notify_body, wiki_path(wiki, page), title, event_id="page/create:" + id)

    notify_websocket(wiki, "pages", page)

# Receive page/update event
def event_page_update(e):
    wiki = e.header("to")
    if not wiki:
        return

    # Ensure wiki exists in database
    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    id = e.content("id")
    page = e.content("page")
    title = content_text(e, "title")
    content = content_text(e, "content")
    if content == None:
        content = ""
    author = e.content("author")
    updated = content_number(e, "updated", 0)
    version = e.content("version")
    name = e.content("name") or ""

    # Validate required fields. The id is the peer's, so it is held to what a
    # sync cursor can carry, or no replica could page past it.
    if not id or not page or not title or not author or not updated or not version:
        return
    if not sync_identifier(id):
        return

    # Enforce the same length caps as action_page_edit, so a replica can't push
    # an oversized row that we'd then store and replicate onward. `name` rides
    # into a revisions row whose id the sender names, a fresh one each event if
    # it likes, so `insert or ignore` need not ignore: unbounded here means one
    # permanent oversized row per event, and a new page id per event skips the
    # version gate entirely.
    if text_length(title) > 255 or (content and len(content) > 1000000):
        return
    if name and not mochi.text.valid(name, "name"):
        return

    author, name = event_author(wikirow, wiki, sender, author, name)
    # A source's claim stands on its replicas, but it is shown through
    # mochi.entity.name, which raises on anything else.
    if not mochi.text.valid(author, "entity"):
        return

    # Same slug rules as the local actions - a rename arriving over P2P must
    # not be able to move a page onto a route-shadowing or route-escaping name.
    if slug_problem(page):
        return

    if not valid_version(version):
        return

    # Same timestamp window event_page_create applies. Without it a far-future
    # `updated` pins this page to the top of Recent Changes and the page lists
    # permanently, since revision rows are never rewritten.
    now = mochi.time.now()
    if updated > now + 86400 or updated < now - 31536000:
        return

    # One transaction from the page's read to its fan-out, as in
    # event_page_create.
    handle = mochi.db.transaction()
    existing = handle.row("select * from pages where id=?", id)

    # Never touch a page id that already belongs to a different wiki.
    if existing and existing["wiki"] != wiki:
        handle.rollback()
        return

    if page_clash(handle, wiki, id, page) or redirect_clash(handle, wiki, page, existing):
        handle.rollback()
        clash_answer(e, wikirow, wiki, sender)
        return

    # As in event_page_create: a revision held already is a second delivery
    # on a source, and on a replica the echo of its own edit.
    claimed = e.content("revision")
    held = revision_held(handle, id, claimed, title, content)
    replica = wikirow.get("source")
    if held and not replica:
        handle.rollback()
        return
    # A source takes a replica's edit only where it still holds the page the
    # edit was made from: one queued while the source was out of reach, made
    # from a version since overtaken, is refused, and the replica pulls.
    if not replica and not base_current(handle, e, existing):
        handle.rollback()
        replica_refuse(e, wiki, sender, "version")
        return
    development_hold("edit", {"wiki": wiki, "page": id})
    version = page_version(wikirow, existing, version)
    if not replica:
        updated = now

    if not existing:
        # Page doesn't exist locally - create it
        handle.execute("insert into pages (id, wiki, page, title, content, author, created, updated, version) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            id, wiki, page, title, content, author, updated, updated, version)
    else:
        handle.execute("update pages set page=?, title=?, content=?, author=?, updated=?, version=? where id=?",
            page, title, content, author, updated, version, id)
    comments_adopt(handle, wiki, id, page)
    # A rename of the wiki's home page takes the home with it, as a rename
    # made here does (action_page_rename).
    home = existing != None and existing["page"] != page and existing["page"] == wikirow.get("home")
    if home:
        handle.execute("update wikis set home=? where id=?", page, wiki)

    # Create revision record with author name
    if replica:
        revision_adopt(handle, id, version, claimed)
    revision, comment = event_revision(e, handle.row, id, version)
    handle.execute("insert or ignore into revisions (id, page, content, title, author, name, created, version, comment) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        revision, id, content, title, author, name, updated, version, comment)

    if replica:
        pull_touch(handle, wiki, "pages", id)
        pull_keep(handle, wiki, "revisions", revision)
    elif sender:
        # A source sends what it stored to every replica, the sender too.
        broadcast_event(wiki, "page/update", {
            "id": id,
            "page": page,
            "title": title,
            "content": content,
            "author": author,
            "name": name,
            "updated": updated,
            "version": version,
            "revision": revision,
            "comment": comment
        }, handle)
    handle.commit()
    if home and not replica:
        broadcast_event(wiki, "setting/set", {"name": "home", "value": page})

    # Notify the local user about edits by other people. The P2P event
    # handler only fires for remote actions — the local user's own edits go
    # through the action handler directly, and the source's echo of one made
    # here is held already.
    if author and not held:
        wiki_name = wikirow.get("name") or ""
        notify_title = mochi.app.label("notifications.page_update.title", page=title, wiki=wiki_name)
        notify_body = mochi.app.label("notifications.page_update.body", author=author_label(name))
        notify("page/update", id, notify_title, notify_body, wiki_path(wiki, page), title, event_id="page/update:" + id + ":" + str(version))

    # A changed slug is a rename, which changes the set of pages.
    if existing and existing["page"] == page:
        notify_websocket(wiki, "edit", page)
    else:
        notify_websocket(wiki, "pages", page, existing["page"] if existing else "")

# Receive page/delete event
def event_page_delete(e):
    wiki = e.header("to")
    if not wiki:
        return

    # Ensure wiki exists in database
    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    id = e.content("id")
    deleted = content_number(e, "deleted", 0)
    version = e.content("version")

    # Validate required fields
    if not id or not deleted or not version:
        return

    # Same version check as event_page_create/update. An unbounded delete
    # version would make every later version - restore takes version+1 - fail
    # valid_version on the replicas, so the page stays deleted there.
    if not valid_version(version):
        return

    # Same timestamp window the sibling handlers apply. The value is compared,
    # so it is read through content_number above: Starlark refuses to order a
    # string against an int, and an unguarded read would abort the handler.
    now = mochi.time.now()
    if deleted > now + 86400 or deleted < now - 31536000:
        return

    # One transaction from the page's read to its fan-out, as in
    # event_page_create.
    handle = mochi.db.transaction()
    existing = handle.row("select * from pages where id=?", id)
    if not existing:
        handle.rollback()
        return

    # Never soft-delete a page id that belongs to a different wiki.
    if existing["wiki"] != wiki:
        handle.rollback()
        return

    # A page deleted here already is, on a source, a second delivery or a
    # delete of what is gone, and on a replica the echo of its own delete,
    # taken for the source's version without a notification.
    replica = wikirow.get("source")
    gone = existing["deleted"] != 0
    if gone and not replica:
        handle.rollback()
        return
    # As for an edit: a delete made from a page the source has since moved
    # past is refused.
    if not replica and not base_current(handle, e, existing):
        handle.rollback()
        replica_refuse(e, wiki, sender, "version")
        return
    version = page_version(wikirow, existing, version)
    if not replica:
        deleted = now

    # Soft delete
    handle.execute("update pages set deleted=?, version=? where id=?", deleted, version, id)

    if replica:
        pull_touch(handle, wiki, "pages", id)
    elif sender:
        # A source sends what it stored to every replica, the sender too.
        broadcast_event(wiki, "page/delete", {
            "id": id,
            "deleted": deleted,
            "version": version
        }, handle)
    handle.commit()
    if gone:
        notify_websocket(wiki, "pages", existing.get("page") or "")
        return

    # Notify subscribers when someone else deletes a page. Use the local
    # page row we just soft-deleted to recover the title + slug for the
    # notification text + link.
    wiki_name = wikirow.get("name") or ""
    page_title = existing.get("title") or existing.get("page") or ""
    page_slug = existing.get("page") or ""
    notify_title = mochi.app.label("notifications.page_delete.title", page=page_title, wiki=wiki_name)
    notify_body = mochi.app.label("notifications.page_delete.body", page=page_title)
    notify("page/delete", id, notify_title, notify_body, wiki_path(wiki, page_slug), page_title, event_id="page/delete:" + id + ":" + str(version))

    notify_websocket(wiki, "pages", page_slug)

# Receive redirect/set event
def event_redirect_set(e):
    wiki = e.header("to")
    if not wiki:
        return

    # Ensure wiki exists in database
    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    source = content_text(e, "source")
    target = content_text(e, "target")
    created = content_number(e, "created", 0)

    # Validate required fields
    if not source or not target or not created:
        return

    # Same normalisation action_redirect_set applies: trim only, because slugs
    # are case-sensitive and the two rules have to agree.
    source = source.strip()
    target = target.strip()
    if not source or not target:
        return

    # Same 100-character caps action_redirect_set applies. redirects is keyed
    # (wiki, source), so an unbounded source is both an unbounded string and an
    # unbounded number of rows.
    if text_length(target) > 100:
        return

    # The same page-slug rules the local path applies, so a peer cannot plant a
    # source the local path would refuse - route-escaping values like ../x, or
    # anything outside letters, numbers, hyphen and underscore.
    if slug_problem(source):
        return

    if source == target:
        return

    # On a replica the source's word on this redirect is the latest, its echo
    # of a redirect set here included, so a pull under way keeps the row and
    # leaves it as this event does (pull_touch), whatever becomes of the event
    # below.
    replica = wikirow.get("source")
    if replica:
        pull_touch(mochi.db, wiki, "redirects", source)

    # A redirect must not name a live page's slug: the page beats it
    # (canonical), so it would only hide the page from a client that reads
    # redirects first, and shadow it should the page move. Same rule as
    # action_redirect_set.
    if mochi.db.exists("select 1 from pages where wiki=? and page=? and deleted=0", wiki, source):
        return

    # The target must be a page we hold. Unlike the checks above this is
    # convergence rather than safety: a redirect can legitimately arrive before
    # the page it points at, so resync instead of dropping it, matching the
    # out-of-order handling in event_tag_add.
    if not mochi.db.exists("select 1 from pages where wiki=? and page=? and deleted=0", wiki, target):
        request_resync(wiki)
        return

    # A replica takes the source's time as sent, within a day ahead and a year
    # behind. A source stamps a replica's redirect with its own clock, as it
    # does a page edit: the replica's chose the order of every holder's copy,
    # and one a day ahead made them all drop the owner's changes to it for
    # that day.
    now = mochi.time.now()
    if not replica:
        created = now
    elif created > now + 86400 or created < now - 31536000:
        return

    # No gate on the time of the row held: a source takes its replicas'
    # changes in the order they arrive, and a replica the source's in the
    # order it sends them (core delivers a stream in order).
    mochi.db.execute("replace into redirects (wiki, source, target, created) values (?, ?, ?, ?)", wiki, source, target, created)

    # If this is a source wiki and the event came from a replica, pass it on to
    # every replica, the sender too: without it a redirect set on one replica
    # reaches the source and stops there, and the sender's own copy is the
    # source's again.
    if not replica and sender:
        broadcast_event(wiki, "redirect/set", {"source": source, "target": target, "created": created})

    notify_websocket(wiki, "redirect", source)

# Receive redirect/delete event
def event_redirect_delete(e):
    wiki = e.header("to")
    if not wiki:
        return

    # Ensure wiki exists in database
    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    source = content_text(e, "source")
    if source:
        source = source.strip()

    # Validate required fields
    if not source:
        return

    mochi.db.execute("delete from redirects where wiki=? and source=?", wiki, source)

    # A pull under way leaves it deleted: a part the source read before the
    # delete would put it back (pull_touch).
    if wikirow.get("source"):
        pull_touch(mochi.db, wiki, "redirects", source)
    elif sender:
        broadcast_event(wiki, "redirect/delete", {"source": source})

    notify_websocket(wiki, "redirect", source)

# Receive tag/add event
def event_tag_add(e):
    page = e.content("page")
    tag = content_text(e, "tag")

    # Validate required fields
    if not page or not tag:
        return

    # Same normalisation and limits action_tag_add applies. tags is keyed
    # (page, tag), so without them every distinct value a peer sends is another
    # permanent row, and the lowercasing keeps remote tags from splitting into
    # case variants of the ones created locally.
    tag = tag.lower().strip()
    if not tag or tag_problem(tag):
        return

    # Check if page exists and get wiki. When it does not, the wiki still has
    # to come from the routed entity so the sender can be checked before
    # anything outbound happens - request_resync below pulls a full dump from
    # the source, and an unchecked peer must not be able to drive that with a
    # fabricated page id.
    pagerow = mochi.db.row("select wiki from pages where id=?", page)
    wiki = pagerow["wiki"] if pagerow else e.header("to")
    if not wiki:
        return

    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    if not pagerow:
        # Out-of-order delivery: page hasn't arrived yet. tags.page FK
        # would FK-fail; resync via the wiki header so we converge.
        request_resync(wiki)
        return

    # Insert tag (ignore if already exists)
    mochi.db.execute("insert or ignore into tags (page, tag) values (?, ?)", page, tag)

    # Pass a replica's tag on to every replica, the sender too, whose own copy
    # is then the source's (pull_touch); insert-or-ignore makes the extra
    # delivery a no-op for anyone who already has it.
    if wikirow.get("source"):
        pull_touch(mochi.db, wiki, "tags", pull_tag(page, tag))
    elif sender:
        broadcast_event(wiki, "tag/add", {"page": page, "tag": tag})

    # The event names the page by id; the reader's page is held by slug.
    tagged = mochi.db.row("select page from pages where id=?", page)
    notify_websocket(wiki, "tag", tagged["page"] if tagged else "")

# Receive tag/remove event
def event_tag_remove(e):
    page = e.content("page")
    # Same read and normalisation event_tag_add applies: a non-string aborted
    # the handler, and add lowercases on both sides, so a remove arriving in a
    # different case never matched and the tag stayed on the replica.
    tag = content_text(e, "tag")
    if tag:
        tag = tag.lower().strip()

    # Validate required fields
    if not page or not tag:
        return

    # Check if page exists and get wiki
    pagerow = mochi.db.row("select wiki from pages where id=?", page)
    if not pagerow:
        return

    wiki = pagerow["wiki"]
    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    mochi.db.execute("delete from tags where page=? and tag=?", page, tag)

    # A pull under way leaves it removed (pull_touch).
    if wikirow.get("source"):
        pull_touch(mochi.db, wiki, "tags", pull_tag(page, tag))
    elif sender:
        broadcast_event(wiki, "tag/remove", {"page": page, "tag": tag})

    # The event names the page by id; the reader's page is held by slug.
    tagged = mochi.db.row("select page from pages where id=?", page)
    notify_websocket(wiki, "tag", tagged["page"] if tagged else "")

# Receive setting/set event
def event_setting_set(e):
    wiki = e.header("to")
    if not wiki:
        return

    # Ensure wiki exists in database
    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    # Settings (e.g. home) are owner-level, matching action_settings_set.
    if not replica_can(wikirow, wiki, sender, "manage", e):
        return

    name = e.content("name")
    value = content_text(e, "value")

    # Validate required fields
    if not name or value == None:
        return

    # Only allow known settings
    if name == "home":
        # Same validation as action_settings_set: the source is trusted by
        # replica_can, and an unvalidated home ("delete") would point the client
        # at a route that destroys the replica.
        if slug_problem(value):
            return
        mochi.db.execute("update wikis set home=? where id=?", value, wiki)
        notify_websocket(wiki)

# Handle rename event from source wiki
def event_rename(e):
    wiki_id = e.header("from")
    name = content_text(e, "name")
    if not name:
        return

    # Same limits action_rename applies. This one writes a single wikis row
    # rather than appending, so it is the mildest of the group - but a name is
    # rendered in the sidebar and in notifications, so it still must not carry
    # angle brackets, newlines, or a megabyte of text.
    if not mochi.text.valid(name, "name") or text_length(name) > 100:
        return

    # Bind to the routed entity as well as the sender. Core delivers an
    # unclaimed frame with an empty `from`, and every wiki this user owns stores
    # source='', so matching on source alone let any peer that knew a wiki id
    # rename one of the recipient's own wikis.
    if not wiki_id:
        return
    wiki = mochi.db.row("select id from wikis where id=? and source=?", e.header("to"), wiki_id)
    if wiki:
        # Both halves, as action_rename does: without the entity update
        # mochi.entity.name() and the directory keep serving the old name.
        mochi.entity.update(wiki["id"], name=name)
        mochi.db.execute("update wikis set name=? where id=?", name, wiki["id"])
        notify_websocket(wiki["id"])

# REPLICATION

# Handle replication request - add requester to replicas list
# Lightweight identity probe: name + fingerprint only (no content). Matches
# feeds/forums information events; content stays behind the sync/broadcast gates.
def event_information(e):
    wiki = e.header("to")
    if not wiki:
        e.write({"error": "errors.wiki_id_is_required", "code": 400})
        return
    row = mochi.db.row("select id, name, source, server, gone from wikis where id=?", wiki)
    if not row:
        e.write({"error": "errors.wiki_not_found", "code": 404})
        return
    # The name/fingerprint is only disclosed to a caller with view access -
    # knowing the id (e.g. from a share link) must not reveal it. Access is
    # grants plus membership, never the entity's privacy field, which decides
    # directory publication only; a public wiki carries the wildcard view grant
    # creation writes and passes this same check.
    if not check_event_access(e.header("from"), wiki, "view"):
        e.write({"error": "errors.access_denied", "code": 403})
        return
    reply = {"name": row["name"], "fingerprint": mochi.entity.fingerprint(wiki) or ""}
    # A copy names its source, so a link to the copy (one shared before copies
    # shared their source) leads the asker to the wiki that is kept up to date.
    if row["source"]:
        if row["gone"]:
            e.write({"error": "errors.source_deleted", "code": 410})
            return
        reply["source"] = row["source"]
        reply["peer"] = source_peer(row)
    e.write(reply)

def event_replicate(e):
    wiki = e.header("to")
    if not wiki:
        return

    # Every sibling handler looks the wiki up before writing; this one relied on
    # the replicas.wiki foreign key to reject an unknown target, which works but
    # only by accident.
    if not mochi.db.exists("select 1 from wikis where id=?", wiki):
        return

    # Get the replica's entity ID from the message header
    replica = e.header("from")
    if not replica or not mochi.text.valid(replica, "entity"):
        return

    # Bound `name`: sender entities are self-minted, (wiki, id) is the primary
    # key and core rate-limits per libp2p peer, so an unbounded name is
    # unbounded storage. valid() caps "name" at 1000 characters.
    name = e.content("name") or ""
    if name and not mochi.text.valid(name, "name"):
        return

    # No view gate here, and do not add one by analogy with forums: action_join
    # is authorised earlier, when event_sync gates the dump on the person's
    # identity. The sender entity is new and cannot hold a grant yet, so gating
    # it would break every private-wiki join. broadcast_event filters on view at
    # send time - on the identity bound below, not on this entity, which holds
    # no grant and never will.

    # The identity whose access the fan-out checks. Signed as that identity over
    # (replica, wiki, identity), so a peer cannot name a grant-holder it is not.
    # An unsigned or unverifiable claim leaves this empty and the fan-out falls
    # back to the entity, which is what a replica predating the binding sends.
    identity = ""
    claimed = e.content("identity")
    signature = e.content("signature")
    if type(claimed) == "string" and type(signature) == "string" and claimed and signature:
        if mochi.text.valid(claimed, "entity") and mochi.entity.verify(claimed, replicate_payload(replica, wiki, claimed), signature):
            identity = claimed

    # Gate on the identity the registration proves. The entity is self-minted
    # and can hold no grant, which is why this was left open; the signed
    # identity bound above is the subject broadcast_event already checks at send
    # time, so it is the one to check here too. Ungated, a peer could fill
    # REPLICAS_MAXIMUM with throwaway entities and lock every real subscriber
    # out of the wiki.
    if identity:
        if not check_event_access(identity, wiki, "view"):
            return
    elif not mochi.access.check(None, "wiki/" + wiki, "view"):
        # Unsigned, so only a wiki that grants view to everyone. None is how
        # that subject is spelled: core refuses the literal "*" as a user id by
        # raising, which aborted this handler instead of refusing the caller.
        # A replica predating the identity binding already receives no fan-out
        # on a private wiki, so this refuses a registration that could never be
        # served rather than taking anything away.
        return

    # Cap NEW registrations only: sender entities are self-minted and core
    # rate-limits per peer, so the row count is otherwise unbounded. An existing
    # replica re-registering is an upsert and always allowed.
    if not mochi.db.exists("select 1 from replicas where wiki=? and id=?", wiki, replica):
        replica_count = mochi.db.row("select count(*) as total from replicas where wiki=?", wiki)
        if replica_count and replica_count["total"] >= REPLICAS_MAXIMUM:
            mochi.log.debug("Wiki " + wiki + " at the replica ceiling, refusing registration from " + replica)
            return

    now = mochi.time.now()

    # Use UPSERT to handle concurrent replicate requests atomically. The core
    # per-user directory learns the replica's route from this (claim-verified)
    # registration, so no peer is stored on the row.
    # An unsigned re-registration must not clear an identity already bound: a
    # legacy resubscribe would otherwise silently demote the replica back to the
    # entity check and stop its fan-out again.
    mochi.db.execute("""insert into replicas (wiki, id, name, identity, subscribed, seen, synced) values (?, ?, ?, ?, ?, 0, 0)
        on conflict(wiki, id) do update set name=excluded.name,
            identity=case when excluded.identity='' then replicas.identity else excluded.identity end""",
        wiki, replica, name, identity, now)

# Handle unreplication notification - remove the replica. Unsubscribing is the
# replica's to ask for; the access rules are the owner's alone, and revoking
# the sender's let a blocked person delete their own deny rows with one event.
def event_unreplicate(e):
    wiki = e.header("to")
    if not wiki:
        return

    # Get the replica's entity ID from message header
    replica = e.header("from")
    if not replica:
        return

    # Only a registered replica has a registration to end.
    if not mochi.db.exists("select 1 from replicas where wiki=? and id=?", wiki, replica):
        return

    # Remove from replicas table, and from the broadcast replay record
    mochi.db.execute("delete from replicas where wiki=? and id=?", wiki, replica)
    mochi.broadcast.subscriber.remove(wiki, replica)

# Handle deleted - the source wiki was deleted (action_delete). This copy is
# kept, read only: nothing can reach the source to sync or take an edit, and
# the pages are what is left of the wiki.
def event_deleted(e):
    wiki = e.header("to")
    if not wiki:
        return
    wikirow = mochi.db.row("select source, gone from wikis where id=?", wiki)
    if not wikirow or not wikirow["source"] or wikirow["gone"]:
        return
    if e.header("from") != wikirow["source"]:
        return
    mochi.db.execute("update wikis set gone=1, pull=0 where id=?", wiki)
    mochi.db.execute("delete from stale where wiki=?", wiki)
    mochi.db.execute("delete from fresh where wiki=?", wiki)
    notify_websocket(wiki)

# Handle refused - the source refused an event this replica sent
# (replica_refuse). The change is already applied here, so discard the local
# copy of what it touched and resync: the import restores what the source
# holds, and a page, tag, redirect or comment it never took goes. A refused
# edit or delete of a page leaves the page here, so its readers keep it until
# the pull: the revision the edit wrote goes, the page is put back to the
# newest revision left, and the pull then takes the source's row, its version
# included, and drops at its end any revision the source never held. A
# refused create takes the page away whole, as the source never held it.
def event_refused(e):
    wiki = e.header("to")
    if not wiki:
        return
    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow or not wikirow["source"]:
        return
    if not validate_event_sender(wikirow, wiki, e.header("from")):
        return

    # What is discarded here is the pull's to take again as the source holds
    # it, even where an event from the source marked it meanwhile
    # (pull_discard).
    event = e.content("event")
    # The refused page edit, kept to tell its author (refused_notice): who
    # wrote it, the page as they named it, and the key of the telling.
    refused = None
    if event == "page/create":
        id = e.content("id")
        if type(id) == "string" and mochi.db.exists("select 1 from pages where id=? and wiki=?", id, wiki):
            page = mochi.db.row("select title, author from pages where id=? and wiki=?", id, wiki)
            refused = {"author": page["author"], "title": page["title"], "slug": "", "key": id}
            mochi.db.execute("delete from tags where page=?", id)
            mochi.db.execute("delete from revisions where page=?", id)
            mochi.db.execute("delete from pages where id=? and wiki=?", id, wiki)
            pull_discard(wiki, "pages", id)
    elif event in ("page/update", "page/delete"):
        id = e.content("id")
        if type(id) == "string" and mochi.db.exists("select 1 from pages where id=? and wiki=?", id, wiki):
            # The revision the refused edit wrote, which a source from before
            # refusals named it does not name: the pull's end drops it then,
            # as one the source does not hold.
            revision = e.content("revision")
            page = mochi.db.row("select page, title, version, deleted from pages where id=? and wiki=?", id, wiki)
            if event == "page/delete" and page["deleted"]:
                # A delete keeps no author, and on a replica only its own
                # person deletes: its rules give no one else edit. One whose
                # page shows again was taken back already, and told.
                refused = {"author": "", "title": page["title"], "slug": page["page"], "key": id + ":" + str(page["version"])}
            if type(revision) == "string" and revision:
                # An edit is told of only where it names the revision it
                # wrote, still held: a refusal heard again finds it gone.
                written = mochi.db.row("select title, author from revisions where id=? and page=?", revision, id)
                if written and event == "page/update":
                    refused = {"author": written["author"], "title": written["title"] or page["title"], "slug": page["page"], "key": revision}
                mochi.db.execute("delete from revisions where id=? and page=?", revision, id)
            newest = mochi.db.row("select title, content, author, created, version from revisions where page=? order by version desc, rowid desc limit 1", id)
            if newest:
                mochi.db.execute("update pages set title=?, content=?, author=?, updated=?, version=?, deleted=0 where id=? and wiki=?",
                    newest["title"], newest["content"], newest["author"], newest["created"], newest["version"], id, wiki)
            pull_discard(wiki, "pages", id)
            for row in mochi.db.rows("select id from revisions where page=?", id) or []:
                pull_discard(wiki, "revisions", row["id"])
            for row in mochi.db.rows("select tag from tags where page=?", id) or []:
                pull_discard(wiki, "tags", pull_tag(id, row["tag"]))
    elif event == "tag/add":
        page = e.content("page")
        tag = e.content("tag")
        if type(page) == "string" and type(tag) == "string" and mochi.db.exists("select 1 from pages where id=? and wiki=?", page, wiki):
            mochi.db.execute("delete from tags where page=? and tag=?", page, tag)
            pull_discard(wiki, "tags", pull_tag(page, tag))
    elif event == "redirect/set":
        source = e.content("source")
        if type(source) == "string":
            mochi.db.execute("delete from redirects where wiki=? and source=?", wiki, source)
            pull_discard(wiki, "redirects", source)
    elif event == "comment/create":
        id = e.content("id")
        if type(id) == "string" and mochi.db.exists("select 1 from comments where id=? and wiki=?", id, wiki):
            for removed in delete_comment_tree(id, wiki):
                pull_discard(wiki, "comments", removed)
    elif event in ("attachment/create", "attachment/update"):
        # An upload the source never took goes; an annotation it refused goes
        # with its row, which the resync files again as the source holds it -
        # the import annotates only rows whose provenance is the source, so a
        # row this replica uploaded would keep the refused caption. A refused
        # delete needs nothing here: the resync files the row again.
        id = e.content("id")
        row = attachment_row(id) if type(id) == "string" else None
        if row and (row["object"] == wiki or (row["kind"] == "comment" and mochi.db.exists("select 1 from comments where id=? and wiki=?", row["object"], wiki))):
            attachment_delete(id)  # attachment-ok: sent by this replica's source (validate_event_sender); the row is the wiki's or one of its comments'

    # A refused edit means the source no longer takes this person's edits:
    # the controls hide now rather than at the resync, which sets it again.
    if e.content("operation") == "edit":
        mochi.db.execute("update wikis set edit=0 where id=?", wiki)
    request_resync(wiki)
    notify_websocket(wiki)
    if refused:
        refused_notice(wikirow, refused, e.content("operation"))

# refused_notice tells the author of a page edit the source refused that it
# was not kept, and why: the page changed at the source first, another page
# there has its address, or editing the wiki is no longer open to them. Only
# where the author is this replica's own person, whom the notification
# reaches (an author of "" is that person); keyed on the edit, so a refusal
# delivered again tells no one twice.
def refused_notice(wikirow, refused, operation):
    info = mochi.entity.info(wikirow["id"])
    if not info or (refused["author"] and refused["author"] != info.get("creator")):
        return
    name = wikirow.get("name") or ""
    title = mochi.app.label("notifications.page_refused.title", page=refused["title"], wiki=name)
    if operation == "version":
        body = mochi.app.label("notifications.page_refused.version")
    elif operation == "slug":
        body = mochi.app.label("notifications.page_refused.slug")
    else:
        body = mochi.app.label("notifications.page_refused.access", wiki=name)
    notify("page/refused", refused["key"], title, body, wiki_path(wikirow["id"], refused["slug"]), refused["title"], event_id="page/refused:" + refused["key"])

# INITIAL SYNC

# Core decodes at most 10,000 elements in one array and 100 MB on one stream,
# each read within 30 seconds, so a large wiki's dump cannot travel as one
# reply. A request carrying `part` (a cursor) is answered with one bounded part:
# at most SYNC_ROWS rows and about SYNC_BYTES bytes, taken in order from the
# lists in SYNC_LISTS, with `next` naming the cursor of the part after it. The
# last part carries no `next`. A request without `part` is for the first part:
# no reply carries the whole wiki at once.
SYNC_ROWS = 1000
SYNC_BYTES = 8388608
SYNC_LISTS = ["pages", "revisions", "tags", "redirects", "comments", "attachments"]
SYNC_START = {"list": "pages", "after": []}
# The most parts one pull follows, across its continuations. Core allows an app
# 600 remote calls a minute to one target.
SYNC_PARTS = 500
# The bytes one attachment row is counted as, and the most a dumped comment
# carries: attachment_store files no more than that on one object.
SYNC_ATTACHMENT = 1024
# The most bytes a cursor key holds. A row whose key is longer could not be
# resumed after, so the owner never pages one, and an id a peer names is held
# to it before it is stored.
SYNC_KEY = 256
# The seconds a pull runs before it leaves the rest to a continuation, well
# under the time limit of the action or event it runs in.
SYNC_TIME = 60
# How many times in a row a continuation whose part went unanswered is tried
# again before the pull waits for the next resync.
SYNC_RETRIES = 3

# development(name, default) -> value: what a test sets for name on a
# development server (mochi.development.value: "parts/rows" for SYNC_ROWS,
# "parts/time" for SYNC_TIME, "parts/key" for SYNC_KEY, the longest key a part
# pages, "parts/delay" for the seconds before a continuation,
# "resync/throttle" for RESYNC_THROTTLE), so a flow can page a small wiki
# without rewriting this file; default everywhere else, and on a core from
# before it.
#
# A test also sets the points where it makes a peer hostile or broken, or a
# race land the same way every time, each inert unless set: "fail/pull" (a
# pull raises once its first part is in), "fail/continue" (a pull that stops
# short leaves no continuation), "parts/short" (a part sends one page fewer
# than it sized), "answers/whole" (the owner answers every sync request whole,
# as one before parts), and development_answer and development_hold below.
def development(name, default):
    return mochi.development.value(name, default) if hasattr(mochi, "development") else default

# development_answer(name, reply) -> reply, or, where a test sets the
# development value answers/<name>, what a hostile or broken peer would send
# in its place, for a test of the side that reads it. The value is a JSON
# object: "is", the whole answer; "set", fields given these values; "unset",
# fields removed; "add", rows put at the end of the lists so named; "head",
# rows put at their start; "each", fields set on every row of them; "repeat",
# copies of a list's first row with these fields changed, put at its end. A
# name with dots in it ("post.attachments") reaches into the answer. Answered
# here: "sync" (a part of event_sync) and "upstream/<event>" (what a replica
# sends its source, source_send).
def development_answer(name, reply):
    text = development("answers/" + name, "")
    if not text:
        return reply
    change = json.decode(text, None)
    if type(change) != "dict":
        return reply
    if "is" in change:
        return change["is"]
    answer = dict(reply) if type(reply) == "dict" else {}
    for path, value in (change.get("set") or {}).items():
        development_place(answer, path, value)
    for path in change.get("unset") or []:
        development_place(answer, path, None, True)
    for path, rows in (change.get("add") or {}).items():
        development_place(answer, path, list(development_found(answer, path) or []) + rows)
    for path, rows in (change.get("head") or {}).items():
        development_place(answer, path, rows + list(development_found(answer, path) or []))
    for path, fields in (change.get("each") or {}).items():
        development_place(answer, path, [development_merged(row, fields) for row in development_found(answer, path) or []])
    for path, copies in (change.get("repeat") or {}).items():
        rows = list(development_found(answer, path) or [])
        if rows:
            development_place(answer, path, rows + [development_merged(rows[0], fields) for fields in copies])
    return answer

# development_found(answer, path) -> what the dotted path names in answer.
def development_found(answer, path):
    node = answer
    for name in path.split("."):
        if type(node) != "dict":
            return None
        node = node.get(name)
    return node

# development_place(answer, path, value, remove) gives the dotted path in
# answer the value, or removes it, copying each dictionary on the way so the
# reply it was copied from is left as it was.
def development_place(answer, path, value, remove=False):
    names = path.split(".")
    node = answer
    for name in names[:-1]:
        child = dict(node.get(name)) if type(node.get(name)) == "dict" else {}
        node[name] = child
        node = child
    if remove:
        node.pop(names[-1], None)
    else:
        node[names[-1]] = value

# development_merged(row, fields) -> a copy of row with fields set, or row as
# it is where it is no dictionary.
def development_merged(row, fields):
    if type(row) != "dict":
        return row
    merged = dict(row)
    merged.update(fields)
    return merged

# development_hold(point, values): where a test sets the development value
# hold/<point>, a hold at that point so a race lands the same way every time.
# The value is a JSON object: "match", values the caller must have (values,
# the point's own, by name) to be held; "when", a query that must also answer
# a row; "run", a statement run once it is held; "fail", raise there (with
# that message, where it is one); "until", a query that answers a row once it
# may go on; "seconds", the most it waits. "arguments" name the values the
# when and until queries take, in order; the statement takes none. Held here:
# "sync" (an owner's part, read and not yet written: wiki) and "edit" (a page
# event, its page read and its version not yet taken: wiki, page).
def development_hold(point, values):
    text = development("hold/" + point, "")
    if not text:
        return
    hold = json.decode(text, None)
    if type(hold) != "dict":
        return
    for name, value in (hold.get("match") or {}).items():
        if values.get(name) != value:
            return
    arguments = [values.get(name) for name in hold.get("arguments") or []]
    if hold.get("when") and not mochi.db.exists(hold["when"], *arguments):
        return
    if hold.get("run"):
        mochi.db.execute(hold["run"])
    if hold.get("fail"):
        fail(hold["fail"] if type(hold["fail"]) == "string" else "held at " + point)
    held = mochi.time.now() + hold.get("seconds", 0)
    for _ in range(10000000):
        if mochi.time.now() >= held or (hold.get("until") and mochi.db.exists(hold["until"], *arguments)):
            break
        # A look at the database: each pass takes wall time, not steps.
        mochi.db.exists("select 1 where 0")

# sync_cursor(value) -> bool: whether value is a part cursor: the list the part
# starts in, and the key of the last row already sent from it (empty at the
# start of the list; two strings for tags, whose key is page and tag).
def sync_cursor(value):
    if type(value) != "dict" or len(value) != 2:
        return False
    if value.get("list") not in SYNC_LISTS:
        return False
    after = value.get("after")
    if type(after) not in ["list", "tuple"] or len(after) > 2:
        return False
    for key in after:
        if type(key) != "string" or len(key) > SYNC_KEY:
            return False
    return True

# comment_identifier(value) -> bool: whether a peer-named comment id may be
# stored. Every wikis host mints comment ids with mochi.uid(), so only that
# shape is accepted; it cannot equal a wiki's entity id, which is longer.
def comment_identifier(value):
    return type(value) == "string" and mochi.text.valid(value, "id")

# comment_member(wiki_id) -> the member(object, kind) predicate attachment_bound
# and the serving helpers take for wiki_id. A wiki's own attachments bind
# directly; a comment's bind only when a comment of this wiki has that id.
def comment_member(wiki_id):
    return lambda object, kind: kind == "comment" and mochi.db.exists("select 1 from comments where id=? and wiki=?", object, wiki_id)

# sync_identifier(value) -> bool: whether a peer-named id may be stored: a
# string no longer than a cursor key.
def sync_identifier(value):
    return type(value) == "string" and value != "" and len(value) <= SYNC_KEY

# sync_key(after, index) -> the cursor's key at index, or "" before every key.
def sync_key(after, index):
    return after[index] if len(after) > index else ""

# sync_window(sizes, budget) -> how many of sizes (rows in key order, each with
# its size in bytes) fit the part, charging them to the budget. The part's first
# row always fits, so a row larger than the byte budget travels alone.
def sync_window(sizes, budget):
    count = 0
    for row in sizes:
        if budget["rows"] <= 0:
            break
        if budget["taken"] > 0 and row["size"] > budget["bytes"]:
            break
        budget["rows"] -= 1
        budget["bytes"] -= row["size"]
        budget["taken"] += 1
        count += 1
    return count

# sync_last(sizes, count, rows, after, keys) -> the cursor key after the rows
# taken from a list, or None when the list is exhausted. The key is the last
# row sent, not the last row sized, so a row written between the two queries is
# never stepped over, and the list is done only when every row sized was sent.
def sync_last(sizes, count, rows, after, keys):
    if count >= len(sizes) and len(rows) >= count:
        return None
    if rows:
        return [rows[-1][k] for k in keys]
    if count > 0:
        return [sizes[count - 1][k] for k in keys]
    return list(after)

# One list's share of a part: (rows, cursor key or None). Each runs the dump's
# rules itself on every part: deleted pages travel as tombstones, revisions and
# tags only for live pages, comments only undeleted.
def sync_pages(wiki, after, budget):
    sizes = mochi.db.rows("select id, (case when deleted=0 then length(cast(title as blob)) + length(cast(content as blob)) + length(cast(author as blob)) else 0 end) + length(cast(page as blob)) + 64 as size from pages where wiki=? and id>? and length(cast(id as blob))<=? order by id limit ?", wiki, sync_key(after, 0), budget["key"], budget["rows"] + 1) or []
    count = sync_window(sizes, budget)
    rows = []
    if count:
        # A test's part sends one page fewer than it sized, as a page removed
        # between the two reads leaves it (development "parts/short").
        taken = max(count - 1, 1) if development("parts/short", False) else count
        for row in mochi.db.rows("select * from pages where wiki=? and id>? and id<=? and length(cast(id as blob))<=? order by id limit ?", wiki, sync_key(after, 0), sizes[count - 1]["id"], budget["key"], taken) or []:
            if row["deleted"]:
                rows.append({"id": row["id"], "page": row["page"], "title": "", "content": "",
                             "author": "", "created": 0, "updated": 0,
                             "version": row["version"], "deleted": row["deleted"]})
            else:
                rows.append(row)
    return rows, sync_last(sizes, count, rows, after, ["id"])

def sync_revisions(wiki, after, budget):
    sizes = mochi.db.rows("select r.id as id, length(cast(r.content as blob)) + length(cast(r.title as blob)) + length(cast(r.author as blob)) + length(cast(r.name as blob)) + length(cast(r.comment as blob)) + 64 as size from revisions r join pages p on p.id=r.page where p.wiki=? and p.deleted=0 and r.id>? and length(cast(r.id as blob))<=? order by r.id limit ?", wiki, sync_key(after, 0), budget["key"], budget["rows"] + 1) or []
    count = sync_window(sizes, budget)
    rows = []
    if count:
        rows = mochi.db.rows("select r.* from revisions r join pages p on p.id=r.page where p.wiki=? and p.deleted=0 and r.id>? and r.id<=? and length(cast(r.id as blob))<=? order by r.id limit ?", wiki, sync_key(after, 0), sizes[count - 1]["id"], budget["key"], count) or []
    return rows, sync_last(sizes, count, rows, after, ["id"])

def sync_tags(wiki, after, budget):
    page = sync_key(after, 0)
    tags = mochi.db.rows("select t.page as page, t.tag as tag from tags t join pages p on p.id=t.page where p.wiki=? and p.deleted=0 and (t.page>? or (t.page=? and t.tag>?)) and length(cast(t.page as blob))<=? and length(cast(t.tag as blob))<=? order by t.page, t.tag limit ?", wiki, page, page, sync_key(after, 1), budget["key"], budget["key"], budget["rows"] + 1) or []
    for t in tags:
        t["size"] = len(t["page"]) + len(t["tag"]) + 16
    count = sync_window(tags, budget)
    rows = [{"page": t["page"], "tag": t["tag"]} for t in tags[:count]]
    return rows, sync_last(tags, count, rows, after, ["page", "tag"])

def sync_redirects(wiki, after, budget):
    redirects = mochi.db.rows("select * from redirects where wiki=? and source>? and length(cast(source as blob))<=? order by source limit ?", wiki, sync_key(after, 0), budget["key"], budget["rows"] + 1) or []
    for r in redirects:
        r["size"] = len(r["source"]) + len(r["target"]) + 64
    count = sync_window(redirects, budget)
    rows = [{"wiki": r["wiki"], "source": r["source"], "target": r["target"], "created": r["created"]} for r in redirects[:count]]
    return rows, sync_last(redirects, count, rows, after, ["source"])

def sync_comments(wiki, after, budget):
    sizes = mochi.db.rows("select id, length(cast(body as blob)) + length(cast(name as blob)) + length(cast(author as blob)) + length(cast(signature as blob)) + 256 as size from comments where wiki=? and deleted=0 and id>? and length(cast(id as blob))<=? order by id limit ?", wiki, sync_key(after, 0), budget["key"], budget["rows"] + 1) or []
    count = sync_window(sizes, budget)
    rows = []
    # The columns a replica stores, and no more: origin names the replica that
    # submitted a comment, which is the source's business alone.
    if count:
        rows = mochi.db.rows("select id, page, slug, parent, author, name, body, created, edited, signature from comments where wiki=? and deleted=0 and id>? and id<=? and length(cast(id as blob))<=? order by id limit ?", wiki, sync_key(after, 0), sizes[count - 1]["id"], budget["key"], count) or []
    # Each comment's attachments ride inside it, charged to the bytes left; a
    # comment whose attachments overrun them waits for the next part.
    attached = {}
    ids = [c["id"] for c in rows]
    for start in range(0, len(ids), 500):
        attached.update(attachment_list_many(ids[start:start + 500], kind="comment"))
    kept = []
    for c in rows:
        atts = (attached.get(c["id"]) or [])[:attachment_object_maximum]
        cost = SYNC_ATTACHMENT * len(atts)
        if kept and cost > budget["bytes"]:
            break
        budget["bytes"] -= cost
        if atts:
            c["attachments"] = atts
        kept.append(c)
    if len(kept) < len(rows):
        return kept, [kept[-1]["id"]]
    return kept, sync_last(sizes, count, kept, after, ["id"])

def sync_attachments(wiki, after, budget):
    attachments = mochi.db.rows("select * from attachments where object=? and kind='object' and id>? and length(cast(id as blob))<=? order by id limit ?", wiki, sync_key(after, 0), budget["key"], budget["rows"] + 1) or []
    for row in attachments:
        row["size"] = SYNC_ATTACHMENT
    count = sync_window(attachments, budget)
    prefix = mochi.app.url()
    rows = [attachment_map(row, prefix, "") for row in attachments[:count]]
    return rows, sync_last(attachments, count, rows, after, ["id"])

def sync_list(wiki, name, after, budget):
    if budget["rows"] <= 0:
        return [], list(after)
    if name == "pages":
        return sync_pages(wiki, after, budget)
    if name == "revisions":
        return sync_revisions(wiki, after, budget)
    if name == "tags":
        return sync_tags(wiki, after, budget)
    if name == "redirects":
        return sync_redirects(wiki, after, budget)
    if name == "comments":
        return sync_comments(wiki, after, budget)
    return sync_attachments(wiki, after, budget)

# sync_part(wiki, cursor) -> (lists, next): one bounded part of the dump from
# cursor on, and the cursor of the part after it, or None after the last.
def sync_part(wiki, cursor):
    budget = {"rows": development("parts/rows", SYNC_ROWS), "bytes": SYNC_BYTES, "taken": 0, "key": development("parts/key", SYNC_KEY)}
    lists = {}
    for name in SYNC_LISTS:
        lists[name] = []
    after = list(cursor["after"])
    for name in SYNC_LISTS[SYNC_LISTS.index(cursor["list"]):]:
        rows, last = sync_list(wiki, name, after, budget)
        lists[name] = rows
        if last != None:
            return lists, {"list": name, "after": last}
        after = []
    return lists, None

# Handle sync request - send full wiki dump to requester
def event_sync(e):
    wiki = e.header("to")
    if not wiki:
        e.write({"error": "errors.wiki_id_is_required", "code": 400})
        return

    # Verify wiki exists
    if not mochi.db.exists("select 1 from wikis where id=?", wiki):
        e.write({"error": "errors.wiki_not_found", "code": 404})
        return

    # Check if requester has view access
    requester = e.header("from")
    if not check_event_access(requester, wiki, "view"):
        e.write({"error": "errors.access_denied", "code": 403})
        return

    # Determine requester's permissions, and whether anyone may read: what the
    # rules grant, never the entity's privacy, which only decides the
    # directory listing and stays "public" when an owner restricts the wiki
    # later. The replica mirrors both on every sync. privacy follows public
    # for a replica that still reads it at its join.
    can_edit = check_event_access(requester, wiki, "edit")
    public = mochi.access.check(None, "wiki/" + wiki, "view")
    wikirow = mochi.db.row("select name, home from wikis where id=?", wiki)
    # The pages a schema step moved, which a replica made since did not move
    # itself: few, one per page that held a reserved name, so every part
    # carries them whole.
    moves = {}
    for row in mochi.db.rows("select source, target from moves where wiki=? limit ?", wiki, MOVES_MAXIMUM) or []:
        moves[row["source"]] = row["target"]
    reply = {
        "status": "200",
        "source": wiki,  # Source wiki entity ID for attachment fetching
        "name": wikirow["name"] if wikirow else "",
        "home": wikirow["home"] if wikirow else "home",
        "public": public,
        "privacy": "public" if public else "private",
        "permissions": {"view": True, "edit": can_edit},
        "moves": moves,
    }

    # One part of the dump. The gate above runs for every part, so a peer that
    # loses view access stops at its next part; the part echoes its cursor, which
    # tells the requester the reply is a part held to SYNC_ROWS. A request that
    # names no part is for the first: no reply carries the whole wiki at once.
    part = e.content("part")
    if part == None:
        part = SYNC_START
    if not sync_cursor(part):
        e.write({"error": "errors.invalid_data", "code": 400})
        return
    lists, next = sync_part(wiki, part)
    development_hold("sync", {"wiki": wiki})
    # A test's owner answers every request whole, naming no part, as one
    # before parts (development "answers/whole").
    if development("answers/whole", False):
        for _ in range(SYNC_PARTS):
            if not next:
                break
            more, next = sync_part(wiki, next)
            for name in SYNC_LISTS:
                lists[name] = list(lists[name]) + list(more[name])
        reply.update(lists)
        e.write(development_answer("sync", reply))
        return
    reply.update(lists)
    reply["part"] = part
    if next:
        reply["next"] = next
    e.write(development_answer("sync", reply))

# Handle attachment/create - replica notifies source that it uploaded a file.
# Source fetches the file from the replica via stream and saves locally.
def event_attachment_create(e):
    wiki = e.header("to")
    mochi.log.debug("attachment/create: to=%s", wiki)
    if not wiki:
        mochi.log.debug("attachment/create: no wiki header, returning")
        return

    # Verify wiki exists and is a source wiki (not a replica)
    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        mochi.log.debug("attachment/create: wiki not found in db")
        return

    if wikirow.get("source"):
        mochi.log.debug("attachment/create: wiki is replica, ignoring")
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        mochi.log.debug("attachment/create: sender %s not valid", sender)
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        mochi.log.debug("attachment/create: sender %s lacks edit access", sender)
        return

    # Get attachment metadata from event content
    attachment_id = e.content("id")
    name = content_text(e, "name")
    content_type = content_text(e, "content_type", "")
    created = content_number(e, "created", 0)
    replica = e.content("replica")

    mochi.log.debug("attachment/create: id=%s name=%s replica=%s", attachment_id, name, replica)

    if not attachment_id or not name or not replica:
        mochi.log.debug("attachment/create: missing required fields")
        return

    # The stream target must be the sender: `replica` is event content, so
    # otherwise an authorised replica could make us open an outbound stream to
    # any entity and store whatever came back under its chosen id.
    if replica != sender:
        mochi.log.debug("attachment/create: replica %s is not the sender %s", replica, sender)
        return

    # Bound the metadata: it lands in the attachment store and is rendered to
    # readers. Length and control characters only - the charset stays open so
    # non-ASCII filenames keep working.
    if len(name) > 255 or not mochi.text.valid(name, "line"):
        mochi.log.debug("attachment/create: rejecting name")
        return
    if len(content_type) > 100:
        mochi.log.debug("attachment/create: rejecting content type")
        return

    # Validate timestamp is within reasonable range (not more than 1 day in future or 1 year in past)
    if created:
        now = mochi.time.now()
        if created > now + 86400 or created < now - 31536000:
            mochi.log.debug("attachment/create: timestamp out of range: %s", created)
            return

    # Check if we already have this attachment
    if attachment_exists(attachment_id):
        mochi.log.debug("attachment/create: attachment %s already exists, skipping", attachment_id)
        return

    mochi.log.debug("Fetching attachment %s from replica %s", attachment_id, replica)

    # Open stream to the replica to fetch the file data. The replica's peer is no
    # longer stored locally (the replicas.peer column was dropped in schema 2);
    # the core per-user learned directory carries the route to a private replica
    # now (#209 / #220), so a plain mochi.stream to the replica entity resolves it.
    stream = mochi.stream(
        {"from": wiki, "to": replica, "service": "wikis", "event": "attachment/fetch"},
        {"id": attachment_id}
    )

    if not stream:
        mochi.log.error("Failed to open stream to replica %s", replica)
        return

    # Read response status first
    response = stream.read()
    mochi.log.debug("Fetch response: %s", response)
    if not response or response.get("status") != "200":
        mochi.log.error("Failed to fetch attachment %s from replica %s: %s",
            attachment_id, replica, response.get("error") if response else "no response")
        return

    # Stream directly to attachment storage with the original ID (no temp file
    # needed), bounded to and held to the size the replica declared with the
    # row; a replica from before the size travelled declares nothing.
    size = e.content("size")
    attachment = attachment_receive(wiki, name, stream, content_type, attachment_id,
                                    declared=attachment_number(size) if size != None else None)

    if attachment:
        mochi.log.debug("Created attachment %s from replica %s", attachment_id, replica)
        # Tell the replicas through this app's own event, as an upload here
        # does; the handler checks the sender's edit access before storing. The
        # supplying replica already has the file, and keeps its own row; the
        # copy it is sent marks the row as the source's for a pull under way.
        broadcast_event(wiki, "attachment/add", {
            "attachments": [{
                "id": attachment["id"],
                "name": attachment["name"],
                "size": attachment["size"],
                "content_type": attachment.get("type") or attachment.get("content_type", ""),
                "rank": attachment.get("rank", 0),
                "created": attachment.get("created", 0),
            }],
        })
        notify_websocket(wiki, "attachment")

# Handle attachment/delete event - replica notifies source that they deleted an attachment
# Source deletes locally and broadcasts to other replicas
def event_attachment_delete(e):
    wiki = e.header("to")
    if not wiki:
        return

    # Verify wiki exists and is a source wiki (not a replica)
    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    if wikirow.get("source"):
        # This wiki is itself a replica, ignore
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    attachment_id = e.content("id")

    if not attachment_id:
        return

    # Bind the attachment to this wiki before deleting - attachment_delete
    # resolves the id across the owner's whole wikis DB, so without this an
    # edit-replica of one wiki could delete another wiki's attachment by id.
    # Mirrors event_attachment_fetch / serve_attachment.
    att = attachment_get(attachment_id)
    if not att:
        return
    if not attachment_bound(att, wiki, comment_member(wiki)):
        return

    # Delete locally and broadcast removal to other replicas
    attachment_delete(attachment_id)  # attachment-ok: validate_event_sender and replica_can edit above; attachment_bound to this wiki
    broadcast_event(wiki, "attachment/remove", {"id": attachment_id})
    mochi.log.debug("Deleted attachment %s from replica %s", attachment_id, sender)
    notify_websocket(wiki, "attachment")

# P2P event: attachment/update — a replica edited an attachment's caption.
# Source-side counterpart of action_attachment_update: same sender checks as
# attachment/delete, the same wiki binding, then apply and restate to the
# other replicas through attachment/add (a known id is an annotation update).
def event_attachment_update(e):
    wiki = e.header("to")
    if not wiki:
        return

    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    if wikirow.get("source"):
        # This wiki is itself a replica, ignore
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    attachment_id = e.content("id")
    if not attachment_id:
        return

    att = attachment_get(attachment_id)
    if not att:
        return
    if not attachment_bound(att, wiki, comment_member(wiki)):
        return

    caption = attachment_text(e.content("caption", ""), attachment_text_maximum)
    updated = attachment_update(attachment_id, caption, att.get("description", ""))  # attachment-ok: validate_event_sender and replica_can edit above; attachment_bound to this wiki
    if not updated:
        return
    broadcast_event(wiki, "attachment/add", {"attachments": [{"id": updated["id"], "name": updated["name"],
        "size": updated["size"], "content_type": updated.get("type") or updated.get("content_type", ""),
        "caption": updated.get("caption", ""), "description": updated.get("description", ""),
        "rank": updated.get("rank", 0), "created": updated.get("created", 0)}]})
    notify_websocket(wiki, "attachment")

# Handle attachment/fetch event - serve attachment file data to requester via stream
def event_attachment_fetch(e):
    # attachment_respond takes the requester from the signed header, authorises
    # via the first callback, binds the attachment to this wiki (directly or
    # through a comment via `member`) and streams the bytes.
    wiki = e.header("to")
    wikirow = mochi.db.row("select source from wikis where id=?", wiki)
    upstream = wikirow["source"] if wikirow else ""
    attachment_respond(e, wiki,
        lambda sender, container: (upstream and sender == upstream) or check_event_access(sender, container, "view"),
        member=comment_member(wiki))

# P2P event: attachment/add — store remote attachment metadata (files pulled on demand)
def event_attachment_add(e):
    wiki = e.header("to")
    if not wiki:
        return

    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    attachments = e.content("attachments") or []
    if attachments:
        source = wikirow.get("source") or sender
        attachment_store(attachments, source, wiki)  # attachment-ok: validate_event_sender and replica_can edit above; rows onto this wiki itself
        # What the source names is the source's, a row this replica uploaded
        # included, so a pull under way keeps it as this event leaves it.
        if wikirow.get("source"):
            pull_attachments(mochi.db, wiki, attachments, pull_touch)

    notify_websocket(wiki, "attachment")

# P2P event: attachment/remove — delete attachment metadata
def event_attachment_remove(e):
    wiki = e.header("to")
    if not wiki:
        return

    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    attachment_id = e.content("id")
    if attachment_id:
        # Bind the attachment to this wiki before deleting (see
        # event_attachment_delete) so a colliding id can't reach another wiki's
        # attachment.
        att = attachment_get(attachment_id)
        if att and attachment_bound(att, wiki, comment_member(wiki)):
            attachment_delete(attachment_id)  # attachment-ok: validate_event_sender and replica_can edit above; attachment_bound to this wiki
            # A pull under way leaves it removed (pull_touch).
            if wikirow.get("source"):
                pull_touch(mochi.db, wiki, "attachments", attachment_id)

    notify_websocket(wiki, "attachment")

# Helper: Import wiki dump from sync response
# A number from a remote dump, reduced to an int. These columns are compared
# with > and <, so a string in `updated` made every later page event for that
# page a Starlark type error and wedged the page for good.
def dump_number(value, fallback=0):
    if type(value) == "int":
        return value
    if type(value) == "float":
        return int(value)
    return fallback

# True when every named field of a remote dump row is a string. Checked before
# any len() or slug_problem call, both of which abort the whole import on a
# non-string rather than skipping the row.
def dump_text(row, keys):
    for key in keys:
        if type(row.get(key, "")) != "string":
            return False
    return True

# sync_fetch(source, peer, part) -> one part of source's dump. An owner that
# predates parts ignores `part` and answers the whole dump, which carries no
# `next` and so is complete on its own.
def sync_fetch(source, peer, part):
    return mochi.remote.request(source, "wikis", "sync", {"part": part}, peer)

# The reply is attacker-controlled: a scalar or null raises on .get.
def sync_received(dump):
    return type(dump) == "dict" and not dump.get("error") and dump.get("status") == "200"

# A part (a reply echoing its cursor) is held to the rows a part may carry,
# across all its lists. A whole dump from an owner that predates parts is not.
def sync_bounded(dump):
    if dump.get("part") == None:
        return True
    rows = 0
    for name in SYNC_LISTS:
        value = dump.get(name)
        if value != None and type(value) not in ["list", "tuple"]:
            return False
        rows += len(value or [])
    return rows <= development("parts/rows", SYNC_ROWS)

# sync_follow(wiki, source, peer, dump, started, parts, budget) imports dump, a
# part already received, then pulls and imports the parts after it, each in its
# own transaction, until budget seconds have passed since started. parts counts
# the parts the pull has taken before this one. A join passes a budget of 0, so
# it imports the first part and answers. Answers (outcome, cursor, parts):
# "complete" when the last part arrived; "stopped" when the time ran out, with
# the cursor of the part to resume from; "unanswered" when a part could not be
# fetched, with its cursor; "failed" when a part broke a bound or did not
# import. Whatever stops, the parts before it stay, for a later pull imports
# idempotently. A budget of None is SYNC_TIME.
def sync_follow(wiki, source, peer, dump, started, parts=0, budget=None):
    if budget == None:
        budget = development("parts/time", SYNC_TIME)
    for _ in range(SYNC_PARTS):
        if parts >= SYNC_PARTS:
            break
        parts += 1
        if not sync_bounded(dump) or not import_sync_dump(wiki, dump, False):
            return "failed", None, parts
        next = dump.get("next")
        if next == None:
            return "complete", None, parts
        if not sync_cursor(next):
            return "failed", None, parts
        # A test's pull dies here, as the time limit of the call it runs in
        # would end it (development "fail/pull").
        if development("fail/pull", False):
            fail("the pull ends after its first part")
        if mochi.time.now() - started >= budget:
            return "stopped", next, parts
        # The pull is under way for as long as it fetches: request_resync starts
        # no second one beside it.
        mochi.db.execute("update wikis set synced=? where id=?", mochi.time.now(), wiki)
        dump = sync_fetch(source, peer, next)
        if not sync_received(dump):
            return "unanswered", next, parts
    return "failed", None, parts

# sync_resume(wiki, source, server, outcome, cursor, parts, attempt, pull)
# leaves the rest of a pull that stopped short to a continuation: at once when
# its time ran out, and after a pause when a part went unanswered, SYNC_RETRIES
# times in a row at most. A pull that failed outright waits for the next
# resync. pull is when the pull began (pull_begin), carried to its last part.
def sync_resume(wiki, source, server, outcome, cursor, parts, attempt=0, pull=0):
    data = {"wiki": wiki, "source": source, "server": server or "", "cursor": cursor, "parts": parts, "pull": pull}
    if outcome == "stopped":
        data["attempt"] = 0
        # A test holds the continuation back ("parts/delay"), or leaves none
        # ("fail/continue").
        if not development("fail/continue", False):
            mochi.schedule.after("schedule_sync", data, development("parts/delay", 0))
    elif outcome == "unanswered" and attempt < SYNC_RETRIES:
        data["attempt"] = attempt + 1
        mochi.schedule.after("schedule_sync", data, 60 * (attempt + 1) * (attempt + 1))

# sync_completed(wiki, source, pull): a pull reached the last part, so the
# replica holds the source's state and its idle timer starts again. What it held
# when the pull began and no part named goes (pull_finish).
def sync_completed(wiki, source, pull=0):
    pull_finish(wiki, pull)
    mochi.broadcast.touch(source)
    fp = mochi.entity.fingerprint(wiki)
    if fp:
        mochi.websocket.write(fp, {"type": "wiki/resynced", "wiki": wiki})

# A pull from the source is authoritative for what a replica holds: a page,
# revision, tag, redirect, comment or attachment its dump no longer names was
# deleted there while this replica missed the event (past the log's age, or
# left out of the fan-out). pull_begin keeps the keys of the rows held as the
# pull starts (`stale`); each part's import, and each event from the source
# meanwhile, takes off the keys it names (pull_keep); pull_finish, at the last
# part, deletes what is left. A row made after the pull began is never in the
# set, so a change that arrives while the pull runs is not taken for one the
# source lost. An event from the source also marks what it named (`fresh`,
# pull_touch), and a part leaves those rows as the event left them. A newer
# pull starts its own sets, and the older one's last part then leaves them be.
def pull_begin(wiki, pull):
    mochi.db.execute("delete from stale where wiki=?", wiki)
    mochi.db.execute("delete from fresh where wiki=?", wiki)
    mochi.db.execute("update wikis set pull=? where id=?", pull, wiki)
    mochi.db.execute("insert or ignore into stale (wiki, list, key) select ?, 'pages', id from pages where wiki=?", wiki, wiki)
    mochi.db.execute("insert or ignore into stale (wiki, list, key) select ?, 'revisions', r.id from revisions r join pages p on p.id=r.page where p.wiki=? and p.deleted=0", wiki, wiki)
    mochi.db.execute("insert or ignore into stale (wiki, list, key) select ?, 'tags', t.tag || ' ' || t.page from tags t join pages p on p.id=t.page where p.wiki=? and p.deleted=0", wiki, wiki)
    mochi.db.execute("insert or ignore into stale (wiki, list, key) select ?, 'redirects', source from redirects where wiki=?", wiki, wiki)
    mochi.db.execute("insert or ignore into stale (wiki, list, key) select ?, 'comments', id from comments where wiki=? and deleted=0", wiki, wiki)
    mochi.db.execute("insert or ignore into stale (wiki, list, key) select ?, 'attachments', id from attachments where object=? and kind='object'", wiki, wiki)
    mochi.db.execute("insert or ignore into stale (wiki, list, key) select ?, 'attachments', a.id from attachments a join comments c on c.id=a.object where a.kind='comment' and c.wiki=? and c.deleted=0", wiki, wiki)

# pull_tag(page, tag) -> the key a tag is kept under in `stale`. A tag holds no
# space (tag_problem), so the first one splits it from its page.
def pull_tag(page, tag):
    return tag + " " + page

# pull_keep(handle, wiki, list, key): the source still holds this row, so a
# pull under way leaves it. handle is mochi.db or an import's transaction.
def pull_keep(handle, wiki, list, key):
    if type(key) == "string" and key:
        handle.execute("delete from stale where wiki=? and list=? and key=?", wiki, list, key)

# pull_touch(handle, wiki, list, key): an event from the source made, changed
# or removed this row. A pull under way keeps it (pull_keep) and leaves it as
# the event left it: the source may have read the part naming it before the
# event, and that part would put back what the event changed or removed.
# handle is mochi.db or the event's transaction.
def pull_touch(handle, wiki, list, key):
    if type(key) != "string" or not key:
        return
    pull_keep(handle, wiki, list, key)
    if handle.exists("select 1 from wikis where id=? and pull!=0", wiki):
        handle.execute("insert or ignore into fresh (wiki, list, key) values (?, ?, ?)", wiki, list, key)

# pull_fresh(handle, wiki, list, key) -> whether an event from the source has
# named this row since the pull under way began (pull_touch), so a part's row
# for it is no newer than what the event left.
def pull_fresh(handle, wiki, list, key):
    return handle.exists("select 1 from fresh where wiki=? and list=? and key=?", wiki, list, key)

# pull_discard(wiki, list, key): this replica dropped its copy of a row the
# source refused (event_refused), which the pull under way then takes again
# as the source holds it, even where an event marked it before.
def pull_discard(wiki, list, key):
    if type(key) == "string" and key:
        mochi.db.execute("delete from fresh where wiki=? and list=? and key=?", wiki, list, key)

# pull_attachments(handle, wiki, rows, named): pull_keep, or pull_touch for an
# event, for each attachment row a dump or an event names; anything but a
# list names none.
def pull_attachments(handle, wiki, rows, named=pull_keep):
    if type(rows) not in ["list", "tuple"]:
        return
    for row in rows:
        if type(row) == "dict":
            named(handle, wiki, "attachments", row.get("id"))

# pull_finish(wiki, pull): the last part of the pull begun at `pull` has
# arrived, so what it held at the start and no part named is no longer the
# source's. A pull that began later owns the set by then, and finishes it.
def pull_finish(wiki, pull):
    row = mochi.db.row("select pull from wikis where id=?", wiki)
    if not row or not pull or row["pull"] != pull:
        return
    for s in mochi.db.rows("select list, key from stale where wiki=?", wiki) or []:
        key = s["key"]
        if s["list"] == "pages":
            mochi.db.execute("delete from tags where page in (select id from pages where id=? and wiki=?)", key, wiki)
            mochi.db.execute("delete from revisions where page in (select id from pages where id=? and wiki=?)", key, wiki)
            mochi.db.execute("delete from pages where id=? and wiki=?", key, wiki)
        elif s["list"] == "revisions":
            mochi.db.execute("delete from revisions where id=? and page in (select id from pages where wiki=?)", key, wiki)
        elif s["list"] == "tags":
            parts = key.split(" ", 1)
            if len(parts) == 2:
                mochi.db.execute("delete from tags where tag=? and page=? and page in (select id from pages where wiki=?)", parts[0], parts[1], wiki)
        elif s["list"] == "redirects":
            mochi.db.execute("delete from redirects where wiki=? and source=?", wiki, key)
        elif s["list"] == "comments":
            mochi.db.execute("delete from comments where id=? and wiki=?", key, wiki)
        elif s["list"] == "attachments":
            att = attachment_get(key)
            if att and attachment_bound(att, wiki, comment_member(wiki)):
                attachment_delete(key)  # attachment-ok: a row this replica's own pull left unnamed, attachment_bound to this wiki
    mochi.db.execute("delete from stale where wiki=?", wiki)
    mochi.db.execute("delete from fresh where wiki=?", wiki)
    mochi.db.execute("update wikis set pull=0 where id=?", wiki)
    # A page the pull named and then set aside for another the source put at
    # its slug (page_take) was moved at the source while the pull ran; the
    # event that moved it normally follows, and if it does not, the next pull
    # gives the page its slug.
    if mochi.db.exists("select 1 from pages where wiki=? and page like '~%'", wiki):
        resync_defer(wiki, 61)

# schedule_sync(e): a continuation of a pull sync_resume left, taking the parts
# from its cursor on, within its own time.
def schedule_sync(e):
    if e.source != "schedule":
        return
    wiki = e.data.get("wiki", "")
    source = e.data.get("source", "")
    server = e.data.get("server", "")
    cursor = e.data.get("cursor")
    if type(wiki) != "string" or not mochi.text.valid(source, "entity") or type(server) != "string" or not sync_cursor(cursor):
        return
    # The continuation is of the replica's own pull, from its own source; one
    # for a wiki that has since gone, or whose source said it was deleted,
    # does nothing.
    if not mochi.db.exists("select 1 from wikis where id=? and source=? and gone=0", wiki, source):
        return
    parts = dump_number(e.data.get("parts"))
    attempt = dump_number(e.data.get("attempt"))
    pull = dump_number(e.data.get("pull"))
    started = mochi.time.now()
    mochi.db.execute("update wikis set synced=? where id=?", started, wiki)
    peer = mochi.remote.peer(server) if server else None
    dump = sync_fetch(source, peer, cursor)
    if not sync_received(dump):
        sync_resume(wiki, source, server, "unanswered", cursor, parts, attempt, pull)
        return
    outcome, cursor, parts = sync_follow(wiki, source, peer, dump, started, parts)
    notify_websocket(wiki)
    if outcome == "complete":
        sync_completed(wiki, source, pull)
    else:
        sync_resume(wiki, source, server, outcome, cursor, parts, pull=pull)

def import_sync_dump(wiki, dump, notify=True):
    if not dump or type(dump) != "dict" or dump.get("status") != "200":
        return False

    # One transaction for the whole dump: a malformed row aborts the handler (no
    # try/except), and a partial import would leave pages without their
    # comments. Reads go through the handle to see uncommitted rows
    # (page_outside_wiki depends on it); fields use .get so a missing key skips
    # its row, not the dump.
    handle = mochi.db.transaction()

    moves_take(handle, wiki, dump.get("moves"))

    # Import pages. The source is the authority on what its replica holds, so
    # a page it names is taken as it stands there, its version included: a
    # replica's own count, ahead of the source's, no longer holds the page
    # back. Every row is checked as the event path checks it, and a row that
    # fails is skipped rather than ending the import.
    # Each list keeps every key a row names before any check of the row: the
    # source still holds that row, so the pull's end leaves the copy held
    # here, one from before a check was added included (pull_finish). And a
    # row an event from the source named since the pull began is left as the
    # event left it (pull_fresh).
    pages = dump.get("pages") or []
    for p in pages:
        if type(p) != "dict":
            continue
        id = p.get("id")
        if not sync_identifier(id):
            continue
        pull_keep(handle, wiki, "pages", id)
        if pull_fresh(handle, wiki, "pages", id):
            continue
        version = p.get("version")
        if not valid_version(version):
            continue
        if not dump_text(p, ["page", "title", "content", "author"]):
            continue
        # The dump comes from the remote wiki verbatim, so a page whose slug
        # shadows or escapes a route would be planted here just as easily as
        # over an event.
        slug = p.get("page", "")
        if slug_problem(slug):
            continue
        # Never adopt or reassign a page that already belongs to another wiki.
        if foreign_page(id, wiki, handle):
            continue
        # Same caps the event path applies. The dump is bulk and entirely
        # remote-authored, so it is the cheapest way to plant oversized rows.
        title = p.get("title", "")
        content = p.get("content", "")
        if text_length(title) > 255 or len(content) > 1000000:
            continue
        deleted = dump_number(p.get("deleted"))
        author = p.get("author", "")
        # A deleted page travels as a tombstone, with no author; a live one
        # names the entity history and the changes list resolve.
        if not deleted and not mochi.text.valid(author, "entity"):
            continue
        if not page_take(handle, wiki, id, slug):
            continue
        existing = handle.row("select page, title, content, author, version, deleted from pages where id=?", id)
        if not existing:
            handle.execute("insert into pages (id, wiki, page, title, content, author, created, updated, version, deleted) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                id, wiki, slug, title, content, author, dump_number(p.get("created")), dump_number(p.get("updated")), version, deleted)
        elif deleted:
            # A tombstone carries no content: the copy held keeps what it had,
            # as event_page_delete leaves it.
            if existing["page"] != slug or existing["version"] != version or existing["deleted"] != deleted:
                handle.execute("update pages set page=?, version=?, deleted=? where id=?", slug, version, deleted, id)
        elif existing["page"] != slug or existing["title"] != title or existing["content"] != content or existing["author"] != author or existing["version"] != version or existing["deleted"] != 0:
            handle.execute("update pages set page=?, title=?, content=?, author=?, created=?, updated=?, version=?, deleted=0 where id=?",
                slug, title, content, author, dump_number(p.get("created")), dump_number(p.get("updated")), version, id)
        comments_adopt(handle, wiki, id, slug)

    # Import revisions. The page must be one this wiki holds - the foreign key
    # alone is satisfied by ANY page in the database, so without this a dump can
    # graft revisions onto another wiki's page, where they surface through the
    # public history, changes and RSS endpoints and can be reverted into place.
    revisions = dump.get("revisions") or []
    for r in revisions:
        if type(r) != "dict":
            continue
        id = r.get("id")
        if not sync_identifier(id):
            continue
        version = r.get("version")
        pull_keep(handle, wiki, "revisions", revision_key(handle.row, r.get("page"), version, id))
        if not valid_version(version):
            continue
        if not dump_text(r, ["page", "title", "content", "author", "name", "comment"]):
            continue
        page = r.get("page", "")
        if page_outside_wiki(page, wiki, handle):
            continue
        if not mochi.text.valid(r.get("author", ""), "entity"):
            continue
        # Revision ids come from the dump, so each distinct id is another
        # permanent row; cap the strings it carries as the event path does:
        # the title, name and comment in characters, as the pages above, the
        # events and the actions count them, and the content in bytes.
        if text_length(r.get("title", "")) > 255 or len(r.get("content", "")) > 1000000:
            continue
        if text_length(r.get("name", "")) > 1000 or text_length(r.get("comment", "")) > 1000:
            continue
        # This replica's own edit, which the source stored under the version
        # it assigned, is that one row under that version.
        revision_adopt(handle, page, version, id)
        stored = revision_identifier(handle.row, page, version, id)
        handle.execute("insert or ignore into revisions (id, page, content, title, author, name, created, version, comment) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            stored, page, r.get("content", ""), r.get("title", ""), r.get("author", ""), r.get("name", ""),
            dump_number(r.get("created")), version, revision_note(r.get("comment", "")))

    # Import tags - same rule as revisions. A tag is held lowercased, so the
    # key is taken from the row as one is stored.
    tags = dump.get("tags") or []
    for t in tags:
        if type(t) != "dict" or not dump_text(t, ["page", "tag"]):
            continue
        page = t.get("page", "")
        tag = t.get("tag", "").lower().strip()
        pull_keep(handle, wiki, "tags", pull_tag(page, tag))
        if pull_fresh(handle, wiki, "tags", pull_tag(page, tag)):
            continue
        if page_outside_wiki(page, wiki, handle):
            continue
        if not tag or tag_problem(tag):
            continue
        handle.execute("insert or ignore into tags (page, tag) values (?, ?)", page, tag)

    # Import redirects
    redirects = dump.get("redirects") or []
    for r in redirects:
        if type(r) != "dict" or not dump_text(r, ["source", "target"]):
            continue
        source_slug = (r.get("source") or "").strip()
        target_slug = (r.get("target") or "").strip()
        if not source_slug:
            continue
        pull_keep(handle, wiki, "redirects", source_slug)
        if pull_fresh(handle, wiki, "redirects", source_slug):
            continue
        if not target_slug:
            continue
        # redirects is keyed (wiki, source): unbounded source means unbounded
        # rows as well as an unbounded string.
        if text_length(target_slug) > 100:
            continue
        # Same rules as the live paths: slug charset, and no redirect from a
        # live page's slug. One held here already goes rather than being left:
        # it would shadow the page again should the page move.
        if slug_problem(source_slug):
            continue
        if handle.exists("select 1 from pages where wiki=? and page=? and deleted=0", wiki, source_slug):
            handle.execute("delete from redirects where wiki=? and source=?", wiki, source_slug)
            continue
        handle.execute("replace into redirects (wiki, source, target, created) values (?, ?, ?, ?)", wiki, source_slug, target_slug, dump_number(r.get("created")))

    # Import comments. Same rule as pages - never reassign a comment that
    # already belongs to another wiki. A cross-wiki parent is dropped rather
    # than rejecting the comment, matching event_comment_create.
    comments = dump.get("comments") or []
    imported_comments = []
    # Read the canonical wiki id from OUR row, not from dump["source"]. The dump
    # is entirely remote-controlled, so letting it name the wiki a signature is
    # checked against would let a sender replay a genuine comment of Alice's from
    # one wiki into another by claiming that wiki as the source.
    wikirow_local = handle.row("select source from wikis where id=?", wiki) or {}
    signed_wiki = canonical_wiki(wikirow_local, wiki)
    for c in comments:
        if type(c) != "dict":
            continue
        id = c.get("id")
        if not comment_identifier(id):
            continue
        # Kept with its files, as every list keeps what a row names, so a
        # comment held from before signatures were required stays.
        pull_keep(handle, wiki, "comments", id)
        pull_attachments(handle, wiki, c.get("attachments"))
        if pull_fresh(handle, wiki, "comments", id):
            continue
        # Every field is checked before any is used: a non-string aborted the
        # whole import at len() or slug_problem. created and edited are signed,
        # so they are taken as sent, but only as numbers.
        if not dump_text(c, ["parent", "author", "name", "body", "signature"]):
            continue
        place = comment_place(wiki, c.get("page"), c.get("slug"), handle.row)
        if not place:
            continue
        page, slug = place
        created = c.get("created", 0)
        edited = c.get("edited", 0)
        if type(created) != "int" or type(edited) != "int":
            continue
        if foreign_comment(id, wiki, handle):
            continue
        # Same caps event_comment_create applies, for the same reason: the id
        # is dump-supplied, so each one is another permanent row.
        author = c.get("author", "")
        name = c.get("name", "")
        body = c.get("body", "")
        signature = c.get("signature", "")
        if text_length(body) > 100000 or text_length(name) > 1000:
            continue
        if not mochi.text.valid(author, "entity"):
            continue
        # Same authorship rule as event_comment_create, or forging would just
        # mean waiting for a resync. An edited comment is attested by its edit
        # signature (covering the current body), an unedited one by its create
        # signature.
        if edited:
            verified = mochi.entity.verify(author, comment_edit_payload(id, signed_wiki, author, body, edited), signature)
        else:
            verified = comment_verified(author, id, signed_wiki, page, slug, c.get("parent", ""), name, body, created, signature)
        if not verified:
            mochi.log.debug("wikis: dropped comment %s from the %s dump: bad or missing author signature for %s" % (id, wiki, author))
            continue

        # Local threading correction only, kept out of the signed value - see
        # event_comment_create for why the signed parent is never rewritten.
        parent = c.get("parent", "")
        if parent and foreign_comment(parent, wiki, handle):
            parent = ""
        # The dump carries live comments only, and deleted is no part of any
        # signature. origin is the replica that submitted a comment; here,
        # where every comment comes from the source, it is the source.
        handle.execute("replace into comments (id, wiki, page, slug, parent, author, name, body, created, edited, deleted, origin, signature) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)",
            id, wiki, page, slug, parent, author, name, body, created, edited, wikirow_local.get("source") or "", signature)
        imported_comments.append(c)

    # The wiki's own attachments the source names stay, and those an event
    # from the source named since the pull began are left as it left them.
    pull_attachments(handle, wiki, dump.get("attachments"))
    attachments = dump.get("attachments")
    if type(attachments) not in ["list", "tuple"]:
        attachments = []
    attachments = [row for row in attachments if type(row) != "dict" or type(row.get("id")) != "string" or not pull_fresh(handle, wiki, "attachments", row.get("id"))]

    # Whether the source accepts this person's edits, from every reply: the
    # write actions here require it as well as the local rules. A reply
    # without it is a refusal.
    if wikirow_local.get("source"):
        permissions = dump.get("permissions")
        editable = 1 if type(permissions) == "dict" and permissions.get("edit") == True else 0
        handle.execute("update wikis set edit=? where id=?", editable, wiki)

    handle.commit()

    if wikirow_local.get("source"):
        sync_public(wiki, dump.get("public") == True)

    # Attachment metadata lives in app.db, on a different connection, so it is
    # not covered by the transaction above - store it only once those rows are
    # actually committed, or a rolled-back import would leave metadata behind.
    # The rows are fetched later from the entity they name, which is the source
    # this replica subscribed to, read from our own row as the comments'
    # signatures are: a dump naming any other entity has its rows refused, or
    # a sender could have every later pull of them dial an entity it chose.
    source = wikirow_local.get("source") or ""
    if source and dump.get("source") == source:
        if attachments:
            attachment_store(attachments, source, wiki)  # attachment-ok: this replica's own pull from its source, rows onto this wiki itself under that source
        # Only comments that landed under this wiki. attachment_store binds a
        # row to the object it is given, so an unvalidated comment id would
        # attach these rows to another wiki's comment.
        for c in imported_comments:
            c_atts = c.get("attachments") or []
            if c_atts:
                attachment_store(c_atts, source, c.get("id"), "comment")  # attachment-ok: only comments this pull filed under this wiki

    if notify:
        notify_websocket(wiki)
    return True

# COMMENTS

# Build a page's comment tree from one query; returns (top-level slice, total
# top-level count). Walked iteratively with a visited set and a depth cap:
# `parent` is not a foreign key, so a hostile chain can point anywhere.
# Attachment lookups stay one per returned comment (attachment_list takes one
# object).
# The comments of a page, by its id, which a rename leaves alone.
def page_comments(wiki_id, page_id, limit, offset):
    rows = mochi.db.rows("select * from comments where wiki=? and page=? and deleted=0 order by created desc", wiki_id, page_id) or []

    by_parent = {}
    for r in rows:
        key = r["parent"] or ""
        if key not in by_parent:
            by_parent[key] = []
        by_parent[key].append(r)

    roots = by_parent.get("", [])
    total = len(roots)
    page = roots[offset:offset + limit]

    seen = {}
    pending = []
    for c in page:
        pending.append((c, 0))
    i = 0
    while i < len(pending):
        node = pending[i][0]
        depth = pending[i][1]
        i += 1
        if node["id"] in seen:
            continue
        seen[node["id"]] = True
        # origin names the REPLICA that submitted the comment and exists only
        # so replica_can can authorise an edit or delete against it. It is
        # another user's entity id, and the reader has no use for it.
        node.pop("origin", None)
        kids = []
        if depth < 100:
            for k in by_parent.get(node["id"], []):
                kids.append(k)
                pending.append((k, depth + 1))
        node["children"] = kids

    # The attachments of every comment answered, a query per 500 rather than
    # one per comment: the list is public, and a page can hold thousands.
    nodes = [entry[0] for entry in pending]
    ids = [node["id"] for node in nodes]
    attached = {}
    for start in range(0, len(ids), 500):
        attached.update(attachment_list_many(ids[start:start + 500], wiki_id, kind="comment"))
    for node in nodes:
        node["attachments"] = attached.get(node["id"]) or []

    return page, total

# Helper: Count comments for a page, by its id
def page_comment_count(wiki_id, page_id):
    row = mochi.db.row("select count(*) as count from comments where wiki=? and page=? and deleted=0", wiki_id, page_id)
    if row:
        return row["count"]
    return 0

# page_slug(page_id) -> the slug a page is at now, or "" for none held.
def page_slug(page_id):
    row = mochi.db.row("select page from pages where id=?", page_id) if page_id else None
    return row["page"] if row else ""

# Helper: Delete a comment and all its descendants, answering the ids deleted.
# Collected iteratively with a worklist rather than recursively so a deeply
# nested (adversarial) comment chain can't blow the Starlark stack. `parent`
# is not a foreign key, so deletion order is unconstrained.
def delete_comment_tree(comment_id, wiki_id):
    pending = [comment_id]
    i = 0
    while i < len(pending):
        # Scope the descendant walk to this wiki so a cross-wiki parent pointer
        # can't drag another wiki's comments into the delete set.
        for child in mochi.db.rows("select id from comments where parent=? and wiki=?", pending[i], wiki_id):
            pending.append(child["id"])
        i += 1
    for cid in pending:
        for att in (attachment_list(cid, wiki_id, kind="comment") or []):
            attachment_delete(att["id"])  # attachment-ok: a comment tree of this wiki, for callers that checked the author or manage, or the source's refusal
        mochi.db.execute("delete from comments where id=? and wiki=?", cid, wiki_id)
    return pending

# List comments for a page
def action_page_comments(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.access_denied")
        return

    slug = a.input("page")
    if not slug:
        a.error.label(400, "errors.missing_page_parameter")
        return

    # Default generously rather than to pagination()'s 50: the web renders the
    # whole tree with no "load more", so a small default would silently hide
    # comments that load today. `truncated` says so explicitly when the cap bites.
    limit, offset = pagination(a, 200)
    # The page the slug shows, as action_page reads it; its comments are kept
    # by its id. A slug that shows no page has none.
    page = get_page(wiki["id"], slug)
    if not page:
        return {"data": {"comments": [], "count": 0, "total": 0, "truncated": False}}
    comments, total = page_comments(wiki["id"], page["id"], limit, offset)
    count = page_comment_count(wiki["id"], page["id"])
    return {"data": {"comments": comments, "count": count, "total": total,
                     "truncated": offset + len(comments) < total}}

# Canonical bytes a comment signature is made over. Fields are length-prefixed
# ("12:hello world") so no content can masquerade as a different split; the
# leading scheme tag keeps create and edit payloads distinct and carries the
# version to bump if the field set changes.
def signature_payload(scheme, parts):
    out = scheme
    for p in parts:
        # Numbers go through int() before str(): a timestamp replayed as
        # 1750000000.0 must produce the bytes the author signed, or the comment
        # silently fails verification.
        s = p if type(p) == "string" else str(int(p))
        out += ":" + str(len(s)) + ":" + s
    return out

# The wiki id every host agrees on: a replica's local entity id differs from the
# owner's, so a signature over the local id fails across hosts. The source id is
# shared; on the origin the wiki is its own source.
def canonical_wiki(wikirow, fallback):
    return wikirow.get("source") or fallback

# What the author signs on create: author, place (wiki, page, parent), content
# and time, so a relay cannot alter any of them. `name` is bound because it is
# the string rendered beside the comment. The page is its id, which a rename
# leaves alone; a comment made before comments were kept by page id signed the
# page's slug then (scheme 1, comment_legacy_payload).
def comment_create_payload(id, wiki, page, parent, author, name, body, created):
    return signature_payload("wikis.comment.create.2",
        [id, wiki, page, parent, author, name, body, created])

def comment_legacy_payload(id, wiki, slug, parent, author, name, body, created):
    return signature_payload("wikis.comment.create.1",
        [id, wiki, slug, parent, author, name, body, created])

# comment_verified(author, id, wiki, page, slug, parent, name, body, created,
# signature) -> bool: whether the author signed the comment: over the page's id,
# or for a comment signed before that (slug is set), over the slug.
def comment_verified(author, id, wiki, page, slug, parent, name, body, created, signature):
    if slug:
        return mochi.entity.verify(author, comment_legacy_payload(id, wiki, slug, parent, author, name, body, created), signature)
    return mochi.entity.verify(author, comment_create_payload(id, wiki, page, parent, author, name, body, created), signature)

# comments_adopt(handle, wiki, id, slug): page id has come to slug in this wiki,
# so the comments made on that slug and held on no page are its: a sender from
# before comments were kept by page id names the slug alone, and its comment
# can arrive before the page. handle is the transaction that put the page there.
def comments_adopt(handle, wiki, id, slug):
    handle.execute("update comments set page=? where wiki=? and page='' and slug=?", id, wiki, slug)

# comment_place(wiki, page, slug, lookup, source) -> (page, slug) or None: where
# a peer's comment is, from its page id and the slug its signature was made
# over. A sender from before comments were kept by page id names the slug
# alone, as "page" with no "slug" beside it: its page is the one this wiki
# holds at that slug, or none yet. On a source (source True), a comment signed
# over its slug is placed by that slug in the same way, whatever page id its
# sender names beside it: the signature binds the slug and not the id, so a
# replica could otherwise put another author's comment on a page of its
# choosing. A replica takes the id its source sends. None for a value of the
# wrong shape.
def comment_place(wiki, page, slug, lookup=None, source=False):
    if slug == None:
        if type(page) != "string" or not page or slug_problem(page):
            return None
        row = (lookup or mochi.db.row)("select id from pages where wiki=? and page=?", wiki, page)
        return (row["id"] if row else "", page)
    if type(page) != "string" or not sync_identifier(page) or type(slug) != "string":
        return None
    if slug and slug_problem(slug):
        return None
    if slug and source:
        row = (lookup or mochi.db.row)("select id from pages where wiki=? and page=?", wiki, slug)
        return (row["id"] if row else "", slug)
    return (page, slug)

# Helper: what a joining user signs when registering as a replica. `from` on a
# replicate carries the replica ENTITY, which is never the subject of an access
# rule - grants only ever go to person identities - so without this the source
# has no authenticated way to know whose view access to check when it fans out,
# and a private wiki's every broadcast drops the replica it just admitted.
# Binding the entity and the source into the payload stops a signature made for
# one replica or one wiki being replayed for another.
def replicate_payload(replica, source, identity):
    return signature_payload("wikis.replicate.1", [replica, source, identity])

# Helper: the content of a replicate registration. An unsignable identity sends
# the bare name rather than refusing: the registration still works, it just
# falls back to the entity check, which is what a source predating the binding
# does anyway.
def replicate_content(name, replica, source, identity):
    content = {"name": name or ""}
    if identity:
        signature = mochi.entity.sign(identity, replicate_payload(replica, source, identity))
        if signature:
            content["identity"] = identity
            content["signature"] = signature
    return content

# Helper: what the author signs when editing their comment. A create signature
# covers the original body, so an edit needs its own or the stored body would no
# longer match anything the author attested to.
def comment_edit_payload(id, wiki, author, body, edited):
    return signature_payload("wikis.comment.edit.1", [id, wiki, author, body, edited])

# Create a comment on a page
def action_comment_create(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "edit"):
        a.error.label(403, "errors.access_denied")
        return

    slug = a.input("page")
    if not slug:
        a.error.label(400, "errors.missing_page_parameter")
        return

    # The comment is on the page the slug shows, as action_page reads it, and
    # is kept by that page's id: one a rename moves keeps its comments.
    page = get_page(wiki["id"], slug) if not slug_problem(slug) else None
    if not page:
        a.error.label(404, "errors.page_not_found")
        return

    body = a.input("body")
    if not body:
        a.error.label(400, "errors.comment_body_is_required")
        return
    if text_length(body) > 100000:
        a.error.label(400, "errors.comment_too_long_max_100_000_characters")
        return

    parent = a.input("parent") or ""
    if parent:
        if not mochi.db.exists("select 1 from comments where id=? and wiki=? and deleted=0", parent, wiki["id"]):
            a.error.label(404, "errors.parent_comment_not_found")
            return

    now = mochi.time.now()
    id = mochi.uid()
    author = a.user.identity.id
    name = a.user.identity.name or ""

    # Sign as the author, not as the wiki. The wiki entity is what replication
    # authenticates, so a wiki-level signature would prove only that this host
    # relayed the comment - exactly the gap this closes. a.user is established
    # above, so this cannot be an anonymous caller signing as the entity owner.
    signature = mochi.entity.sign(author,
        comment_create_payload(id, canonical_wiki(wiki, wiki["id"]), page["id"], parent, author, name, body, now))
    # Refuse rather than store an unsignable comment. It would look fine locally
    # and be dropped by every peer that received it, which is a much harder thing
    # to diagnose than being told at the point of writing.
    if not signature:
        a.error.label(500, "errors.comment_could_not_be_signed")
        return

    mochi.db.execute("insert into comments (id, wiki, page, slug, parent, author, name, body, created, signature) values (?, ?, ?, '', ?, ?, ?, ?, ?, ?)",
        id, wiki["id"], page["id"], parent, author, name, body, now, signature)

    # Save attachments (no push notification — metadata piggybacked on event)
    attachments = attachment_save(a, id, kind="comment") or []
    source = wiki.get("source")

    data = {
        "id": id,
        "wiki": wiki["id"],
        "page": page["id"],
        "slug": "",
        "parent": parent,
        "author": author,
        "name": name,
        "body": body,
        "created": now,
        "signature": signature,
    }

    # Include attachment metadata in event
    if attachments:
        data["attachments"] = [{"id": att["id"], "name": att["name"], "size": att["size"],
            "content_type": att.get("type") or att.get("content_type", ""),
            "rank": att.get("rank", 0), "created": att.get("created", 0)} for att in attachments]

    if source:
        source_send(wiki, "comment/create", data)
    else:
        broadcast_event(wiki["id"], "comment/create", data)

    return {"data": data}

# Edit a comment
def action_comment_edit(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "edit"):
        a.error.label(403, "errors.access_denied")
        return

    id = a.input("id")
    if not id:
        a.error.label(400, "errors.comment_id_is_required")
        return

    comment = mochi.db.row("select * from comments where id=? and wiki=? and deleted=0", id, wiki["id"])
    if not comment:
        a.error.label(404, "errors.comment_not_found")
        return

    # Only the author can edit their own comment
    if comment["author"] != a.user.identity.id:
        a.error.label(403, "errors.you_can_only_edit_your_own_comments")
        return

    body = a.input("body")
    if not body:
        a.error.label(400, "errors.comment_body_is_required")
        return
    if text_length(body) > 100000:
        a.error.label(400, "errors.comment_too_long_max_100_000_characters")
        return

    now = mochi.time.now()

    # Re-sign: the create signature covers the original body. The author check
    # above proves a.user is comment["author"], so this signs as themselves.
    signature = mochi.entity.sign(comment["author"],
        comment_edit_payload(id, canonical_wiki(wiki, wiki["id"]), comment["author"], body, now))
    if not signature:
        a.error.label(500, "errors.comment_could_not_be_signed")
        return

    mochi.db.execute("update comments set body=?, edited=?, signature=? where id=?", body, now, signature, id)

    data = {
        "id": id,
        "wiki": wiki["id"],
        "page": comment["page"],
        "body": body,
        "edited": now,
        "signature": signature,
    }

    source = wiki.get("source")
    if source:
        source_send(wiki, "comment/edit", data)
    else:
        broadcast_event(wiki["id"], "comment/edit", data)

    return {"data": data}

# Delete a comment
def action_comment_delete(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "edit"):
        a.error.label(403, "errors.access_denied")
        return

    id = a.input("id")
    if not id:
        a.error.label(400, "errors.comment_id_is_required")
        return

    comment = mochi.db.row("select * from comments where id=? and wiki=? and deleted=0", id, wiki["id"])
    if not comment:
        a.error.label(404, "errors.comment_not_found")
        return

    # Only the author or wiki owner can delete. a.owner is core's answer for the
    # routed entity, computed against the authenticated caller - get_wiki(a)
    # resolves that same route parameter, so this is the same wiki.
    is_owner = a.owner
    if comment["author"] != a.user.identity.id and not is_owner:
        a.error.label(403, "errors.cannot_delete_others_comment")
        return

    delete_comment_tree(id, wiki["id"])

    data = {
        "id": id,
        "wiki": wiki["id"],
        "page": comment["page"],
    }

    source = wiki.get("source")
    if source:
        source_send(wiki, "comment/delete", data)
    else:
        broadcast_event(wiki["id"], "comment/delete", data)

    return {"data": {"ok": True}}

# P2P event: comment/create
def event_comment_create(e):
    wiki = e.header("to")
    if not wiki:
        return

    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    id = e.content("id")
    place = comment_place(wiki, e.content("page"), e.content("slug"), source=not wikirow.get("source"))
    parent = e.content("parent") or ""
    author = e.content("author")
    name = e.content("name") or ""
    body = content_text(e, "body")
    created = e.content("created")
    signature = e.content("signature") or ""

    if not id or not place or not author or not body or not created:
        return
    page, slug = place
    if not comment_identifier(id) or not content_is_number(created):
        return

    # Same window the page events apply. created is chosen by the commenter and
    # orders every comment list, the comment RSS feed and its lastBuildDate, so
    # a far-future value pinned the comment to the head of all three.
    now = mochi.time.now()
    if created > now + 86400 or created < now - 31536000:
        return

    # Same caps as action_comment_create; the id is attacker-chosen, so each
    # event is a permanent row. Run before the signature check so an oversized
    # body is dropped without hashing it.
    if text_length(body) > 100000:
        return
    if name and not mochi.text.valid(name, "name"):
        return

    # The author must have signed this themselves: everything above proves only
    # that an authorised replica sent it. An entity id is its own ed25519 public
    # key, so `author` alone verifies. Unsigned is refused, not flagged - an
    # optional signature proves nothing - so a pre-signature wikis has its
    # comments dropped here.
    if not comment_verified(author, id, canonical_wiki(wikirow, wiki), page, slug, parent, name, body, created, signature):
        mochi.log.debug("wikis: rejected comment %s on wiki %s from %s: bad or missing author signature for %s" % (id, wiki, sender, author))
        return

    # A comment held here already is, on a source, a second delivery, and on a
    # replica the source's echo of one made here (or one a pull brought first):
    # nothing is stored or announced again, and a replica's pull under way
    # keeps it and its files as the source's.
    held = mochi.db.row("select wiki, author, signature from comments where id=?", id)
    if held:
        if wikirow.get("source") and held["wiki"] == wiki and held["author"] == author and held["signature"] == signature:
            pull_touch(mochi.db, wiki, "comments", id)
            pull_attachments(mochi.db, wiki, e.content("attachments"))
            notify_websocket(wiki, "comment", page_slug(page) or slug)
        return

    # A parent in a different wiki is dropped locally (a missing one is kept for
    # out-of-order delivery). The correction stays out of `parent`: that value
    # is signed, and rebroadcasting a rewritten one would invalidate the
    # signature downstream - each host re-derives its own threading.
    stored_parent = parent
    if stored_parent:
        parent_row = mochi.db.row("select wiki from comments where id=?", stored_parent)
        if parent_row and parent_row["wiki"] != wiki:
            stored_parent = ""

    # origin records the submitting replica: it is the only party allowed to edit
    # or delete this comment remotely (event_comment_edit / event_comment_delete).
    # It answers "which replica sent this", which is a different question from
    # "who wrote this" - the signature above answers that one, and both are kept.
    mochi.db.execute("insert or ignore into comments (id, wiki, page, slug, parent, author, name, body, created, origin, signature) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id, wiki, page, slug, stored_parent, author, name, body, created, sender or "", signature)

    # The insert leaves an id another comment already holds untouched, here or
    # in another wiki. Only this event's own comment goes on to take
    # attachments, be rebroadcast and notify; a repeat or a collision stops.
    stored = mochi.db.row("select wiki, author, signature from comments where id=?", id)
    if not stored or stored["wiki"] != wiki or stored["author"] != author or stored["signature"] != signature:
        return

    # Store comment attachments from event (files pulled on demand)
    attachments = e.content("attachments") or []
    source = wikirow.get("source") or sender
    if attachments:
        if wikirow.get("source"):
            attachment_store(attachments, source, id, "comment")  # attachment-ok: validate_event_sender and replica_can edit above; onto this event's own comment, stored under this wiki
        else:
            # On the source, adopt the bytes now, as feeds, forums, crm and
            # projects do on this same path. attachment_respond answers 404 for
            # a row whose provenance is another peer, so rebroadcasting the
            # submitting replica's rows left every other replica with a
            # permanent 404 until the owner happened to open the page.
            attachment_accept(attachments, sender, id, wiki, "comment")

    # Re-broadcast if we are the source wiki. Every field here is repeated
    # exactly as signed, including the original parent, so downstream replicas
    # verify the author's signature themselves rather than taking this host's
    # word for it - the source wiki relays authorship, it does not vouch for it.
    if not wikirow.get("source") and sender:
        rebroadcast = {
            "id": id,
            "page": page,
            "slug": slug,
            "parent": parent,
            "author": author,
            "name": name,
            "body": body,
            "created": created,
            "signature": signature,
        }
        if attachments:
            rebroadcast["attachments"] = attachments
        # Every replica, the sender too: its copy is the source's then, which a
        # pull under way there keeps.
        broadcast_event(wiki, "comment/create", rebroadcast)
    elif wikirow.get("source"):
        pull_touch(mochi.db, wiki, "comments", id)

    # Notify the local user about comments by other people. The P2P event
    # handler only fires for remote actions — the local user's own
    # comments go through the action handler directly, never here.
    page_row = mochi.db.row("select page, title from pages where id=? and wiki=?", page, wiki) if page else None
    address = page_row["page"] if page_row else slug
    if author:
        page_title = page_row.get("title") if page_row else address
        wiki_name = wikirow.get("name") or ""
        notify_title = mochi.app.label("notifications.comment_create.title", page=page_title, wiki=wiki_name)
        # Truncate the body to a single-line preview at 140 chars so it
        # fits in a notification banner.
        excerpt = text_cut(body, 141)
        notify_body = mochi.app.label("notifications.comment_create.body", author=author_label(name), excerpt=excerpt)
        notify("comment/create", id, notify_title, notify_body, wiki_path(wiki, address + "/comments"), page_title, event_id="comment/create:" + id)

    notify_websocket(wiki, "comment", address)

# P2P event: comment/edit
def event_comment_edit(e):
    wiki = e.header("to")
    if not wiki:
        return

    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    id = e.content("id")
    body = e.content("body")
    edited = e.content("edited")
    signature = e.content("signature") or ""

    if not comment_identifier(id) or not body or not edited:
        return

    # Checked, not coerced: `edited` feeds comment_edit_payload, so rewriting
    # "123" to 123 would change the signed bytes. A non-number cannot be
    # compared either (Starlark will not order str against int).
    if not content_is_number(edited):
        return

    # Clamp the sender-supplied timestamp to the window event_page_create uses.
    # The LWW gate below compares it directly, so an edit stamped far in the
    # future would outrank every later legitimate edit by the real author,
    # permanently.
    now = mochi.time.now()
    if edited > now + 86400 or edited < now - 31536000:
        return

    # LWW gate: skip if our locally-stored edit is at least as new.
    # `edited` is 0 for never-edited comments, so the first edit always
    # wins over the create-time state.
    local = mochi.db.row("select edited, origin, author, page, slug from comments where id=? and wiki=?", id, wiki)
    if not local:
        request_resync(wiki)
        return

    # The new body must be signed by the ORIGINAL author from our own row, or a
    # sender could rewrite the body and supply any signer. This deliberately
    # ends remote body-editing by manage-holders; moderation keeps delete.
    if not mochi.entity.verify(local["author"], comment_edit_payload(id, canonical_wiki(wikirow, wiki), local["author"], body, edited), signature):
        mochi.log.debug("wikis: rejected edit of comment %s on wiki %s from %s: bad or missing author signature for %s" % (id, wiki, sender, local["author"]))
        return

    # A replica may only edit a comment it submitted: replica_can proves general
    # edit access, which on a public wiki is everyone. Locally-authored comments
    # (origin='') are never remotely editable.
    if local["origin"] != sender and not replica_can(wikirow, wiki, sender, "manage", e):
        return
    # On a replica the source's word on the comment is the latest, its echo of
    # an edit made here included, which the gate below drops: a pull under way
    # leaves the comment as it is held after this event (pull_touch), rather
    # than putting back a body the source read before the edit.
    if wikirow.get("source"):
        pull_touch(mochi.db, wiki, "comments", id)
    if local["edited"] >= edited:
        return

    mochi.db.execute("update comments set body=?, edited=?, signature=? where id=? and wiki=?", body, edited, signature, id, wiki)

    # Re-broadcast if we are the source wiki, carrying the author's signature so
    # downstream replicas check it themselves rather than trusting this relay.
    if not wikirow.get("source") and sender:
        broadcast_event(wiki, "comment/edit", {
            "id": id,
            "wiki": wiki,
            "signature": signature,
            "body": body,
            "edited": edited,
        })

    notify_websocket(wiki, "comment", page_slug(local["page"]) or local["slug"])

# P2P event: comment/delete
def event_comment_delete(e):
    wiki = e.header("to")
    if not wiki:
        return

    wikirow = mochi.db.row("select * from wikis where id=?", wiki)
    if not wikirow:
        return

    sender = e.header("from")
    if not validate_event_sender(wikirow, wiki, sender):
        return
    if not replica_can(wikirow, wiki, sender, "edit", e):
        return

    id = e.content("id")
    if not comment_identifier(id):
        return

    comment = mochi.db.row("select * from comments where id=? and wiki=?", id, wiki)
    if not comment:
        return

    # Same rule as event_comment_edit: a replica may only delete a comment it
    # submitted. delete_comment_tree is a HARD delete of the subtree and its
    # attachments, so without this any edit-capable sender could destroy another
    # user's comment thread irrecoverably.
    if comment.get("origin", "") != sender and not replica_can(wikirow, wiki, sender, "manage", e):
        return

    removed = delete_comment_tree(id, wiki)

    # A pull under way leaves the comment and its replies deleted: a part the
    # source read before the delete would put them back (pull_touch).
    if wikirow.get("source"):
        for gone in removed:
            pull_touch(mochi.db, wiki, "comments", gone)

    # Re-broadcast if we are the source wiki
    if not wikirow.get("source") and sender:
        broadcast_event(wiki, "comment/delete", {
            "id": id,
            "wiki": wiki,
            "page": comment["page"],
        })

    notify_websocket(wiki, "comment", page_slug(comment["page"]) or comment["slug"])

# ATTACHMENTS

# Attachment routes are public so anonymous viewers can load a public wiki's
# files; serve_attachment is the gate (on a.user, never ambient ownership) and
# binds the attachment to this wiki.
def action_attachment(a):
    serve_attachment(a, "")

def action_attachment_thumbnail(a):
    serve_attachment(a, "thumbnail")

def action_attachment_preview(a):
    serve_attachment(a, "preview")

def serve_attachment(a, variant):
    attachment = a.input("id")
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.attachment_not_found")
        return

    # The gate and the binding run for replicas too - never defer to "the source
    # enforces access on pull": a revoked or deleted source would keep a cached
    # copy serving. check_access takes its subject from a.user, so an anonymous
    # caller is tested against the "*" grant alone.
    if not check_access(a, wiki["id"], "view"):
        a.error.label(403, "attachment.errors.denied")
        return
    # The source adopts legacy remote-provenance rows on first serve, taking
    # the bytes in; replicas keep pulling to cache. (The live upload path
    # already lands bytes on the source - event_attachment_create pulls at
    # accept - so adoption only heals rows minted before that flow.)
    attachment_serve(a, attachment, wiki["id"],
        variant=variant,
        member=comment_member(wiki["id"]),
        adopt=not wiki.get("source"))

# List all wiki attachments
def action_attachments(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.access_denied")
        return

    # Replica rows are stored under the local wiki id by every write path, so
    # this one lookup covers a replica as well as a source. Merging rows held
    # under the source id would only add entries serve_attachment refuses,
    # since it binds an attachment to wiki["id"].
    attachments = attachment_list(wiki["id"], wiki["id"]) or []
    return {"data": {"attachments": attachments}}

# Upload an attachment
def action_attachment_upload(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "edit"):
        a.error.label(403, "errors.access_denied")
        return

    # If this is a replica wiki, save locally then notify source asynchronously
    source = wiki.get("source")
    if source:
        # Save attachment locally first (immediately available)
        attachments = attachment_save(a, wiki["id"])
        if not attachments:
            a.error.label(400, "errors.no_files_uploaded")
            return

        # Notify source wiki asynchronously for each attachment
        # Source will fetch the file data from us via stream
        for att in attachments:
            source_send(wiki, "attachment/create",
                {
                    "id": att["id"],
                    "name": att["name"],
                    "size": att["size"],
                    "content_type": att.get("type") or att.get("content_type", ""),
                    "created": att["created"],
                    "replica": wiki["id"],  # So source knows where to fetch from
                }
            )

        return {"data": {"attachments": attachments}}

    # Save uploaded attachments (no push notification — metadata piggybacked)
    attachments = attachment_save(a, wiki["id"])

    if not attachments:
        a.error.label(400, "errors.no_files_uploaded")
        return

    # Broadcast attachment metadata to replicas (files pulled on demand)
    broadcast_event(wiki["id"], "attachment/add", {
        "attachments": [{"id": att["id"], "name": att["name"], "size": att["size"],
            "content_type": att.get("type") or att.get("content_type", ""),
            "rank": att.get("rank", 0), "created": att.get("created", 0)} for att in attachments],
    })

    return {"data": {"attachments": attachments}}

# Delete an attachment
def action_attachment_delete(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "delete"):
        a.error.label(403, "errors.access_denied")
        return

    id = a.input("id")
    if not id:
        a.error.label(400, "errors.attachment_id_is_required")
        return

    source = wiki.get("source")

    # Bind the attachment to this wiki before deleting: attachment_delete
    # resolves a bare id across the owner's whole wikis database, which every
    # wiki they hold shares. Same binding as the event handlers and
    # serve_attachment.
    att = attachment_get(id)
    if not att:
        a.error.label(404, "errors.attachment_not_found")
        return
    if not attachment_bound(att, wiki["id"], comment_member(wiki["id"])):
        a.error.label(404, "errors.attachment_not_found")
        return

    # Delete locally (no push notification — metadata piggybacked)
    if not attachment_delete(id):
        a.error.label(404, "errors.attachment_not_found")
        return

    # Source broadcasts removal to replicas
    if not source:
        broadcast_event(wiki["id"], "attachment/remove", {"id": id})

    # Remove references to this attachment from all pages
    ref = "attachments/" + id
    # Live pages only: a deleted page picked up a new revision, a bumped version
    # and a page/update broadcast that peers applied to their deleted row, and
    # the restore path re-broadcasts the content anyway.
    pages = mochi.db.rows("select id, page, title, content, version from pages where wiki=? and content like ? and deleted=0", wiki["id"], "%" + ref + "%")
    now = mochi.time.now()
    author = a.user.identity.id
    name = a.user.identity.name

    for found in pages:
        # Each page read again and written in a transaction of its own, as
        # action_page_edit does: the version it takes and the text it changes
        # are the page's as it stands under the lock.
        handle = mochi.db.transaction()
        page = handle.row("select id, page, title, content, version from pages where id=? and deleted=0", found["id"])
        if not page:
            handle.rollback()
            continue
        new_content = remove_attachment_references(page["content"], id)
        if new_content == page["content"]:
            handle.rollback()
            continue
        base = page_base(page["id"], page["version"], handle)
        version = page["version"] + 1
        handle.execute("update pages set content=?, author=?, updated=?, version=? where id=?",
            new_content, author, now, version, page["id"])
        comment = system_comment("revisions.attachment")
        revision = create_revision(page["id"], page["title"], new_content, author, name, version, comment, handle)
        # Notify: source broadcasts to replicas, replica notifies source
        event_data = {
            "id": page["id"],
            "page": page["page"],
            "title": page["title"],
            "content": new_content,
            "author": author,
            "name": name,
            "updated": now,
            "version": version,
            "revision": revision,
            "comment": comment
        }
        page_send(wiki, handle, "page/update", event_data, base)

    # Notify source of attachment deletion (if replica)
    if source:
        source_send(wiki, "attachment/delete", {"id": id})

    return {"data": {"ok": True}}

# Update an attachment's caption
def action_attachment_update(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return

    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    if not check_access(a, wiki["id"], "edit"):
        a.error.label(403, "errors.access_denied")
        return

    id = a.input("id")
    if not id:
        a.error.label(400, "errors.attachment_id_is_required")
        return

    # a.input always answers a string, so the old type test was dead and the
    # length failure was reported as "access denied" - telling the editor they
    # lack permission rather than that the text is too long.
    caption = a.input("caption", "")
    if text_length(caption) > 1000:
        a.error.label(400, "errors.caption_too_long")
        return

    # Bind the attachment to this wiki before annotating, for the same reason
    # action_attachment_delete does: the id resolves across every wiki this
    # user holds, and edit rights on one must not annotate another's.
    att = attachment_get(id)
    if not att:
        a.error.label(404, "errors.attachment_not_found")
        return
    if not attachment_bound(att, wiki["id"], comment_member(wiki["id"])):
        a.error.label(404, "errors.attachment_not_found")
        return

    updated = attachment_update(id, caption, att.get("description", ""))
    if not updated:
        a.error.label(404, "errors.attachment_not_found")
        return

    source = wiki.get("source")
    restatement = {"attachments": [{"id": updated["id"], "name": updated["name"], "size": updated["size"],
        "content_type": updated.get("type") or updated.get("content_type", ""),
        "caption": updated.get("caption", ""), "description": updated.get("description", ""),
        "rank": updated.get("rank", 0), "created": updated.get("created", 0)}]}
    if source:
        # Replica: applied locally above; the source applies it and restates
        # to the other replicas.
        source_send(wiki, "attachment/update", {"id": id, "caption": caption})
    else:
        # Source: restate the row to replicas; attachment_store treats a known
        # id as an annotation update.
        broadcast_event(wiki["id"], "attachment/add", restatement)

    return {"data": {"attachment": updated}}

# CROSS-APP PROXY ACTIONS

# Proxy user search to people app
def action_users_search(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return
    query = a.input("search", "")
    results = mochi.service.call("people", "users/search", query)
    return {"data": {"results": results}}

# Proxy groups list to people app
def action_groups(a):
    if not a.user:
        a.error.label(401, "errors.not_logged_in")
        return
    groups = mochi.service.call("people", "groups/list")
    return {"data": {"groups": groups}}

# RSS FEED SUPPORT

# wiki_path(wiki, page="") -> string: the address of a wiki, or a page of it,
# under the app's path, which is app.json configuration (mochi.app.url()),
# not a constant: notification links and both feeds are built from it.
def wiki_path(wiki, page=""):
    return "/" + mochi.app.url() + "/" + wiki + (("/" + page) if page else "")

# The two halves of a feed's query, each a select of the same columns, which
# a feed narrows to one wiki and orders: each revision of a live page, and
# each live comment on a live page, under its page's title and address. A
# comment whose page is deleted, not held here or not yet placed (no page id)
# is on no page a reader can open, as the page view shows none of them, so it
# is left out rather than listed with no title and the wiki's own address.
# created is named outright: the union of the two is ordered by it, and a
# compound select's order matches only a name a column is given, so the feed
# of edits and comments failed with no item at all.
RSS_CHANGES = "select 'change' as type, r.id, r.title, r.name, r.created as created, r.version, r.comment as description, p.page as slug, p.wiki from revisions r join pages p on p.id = r.page where p.deleted = 0"
RSS_COMMENTS = "select 'comment' as type, c.id, p.title, c.name, c.created as created, 0 as version, c.body as description, p.page as slug, c.wiki from comments c join pages p on p.wiki = c.wiki and p.id = c.page and p.deleted = 0 where c.deleted = 0"

# Escape special XML characters, dropping each character XML 1.0 has no place
# for (a control character other than tab, newline and carriage return, and
# U+FFFE and U+FFFF): one in a title or a comment made the whole feed
# malformed for every reader.
def escape_xml(s):
    if not s:
        return ""
    if not mochi.text.valid(s, "text") or "￾" in s or "￿" in s:
        s = "".join([c for c in s.codepoints() if c in "\t\n\r" or (ord(c) >= 32 and c != "￾" and c != "￿")])
    s = s.replace("&", "&amp;")
    s = s.replace("<", "&lt;")
    s = s.replace(">", "&gt;")
    s = s.replace('"', "&quot;")
    return s

# Generate or retrieve an RSS token for an entity and mode
def action_rss_token(a):
    if not a.user:
        a.error.label(401, "errors.authentication_required")
        return

    entity = a.input("entity")
    mode = a.input("mode")
    if not entity or not mode:
        a.error.label(400, "errors.missing_entity_or_mode")
        return
    if mode != "changes" and mode != "comments" and mode != "all":
        a.error.label(400, "errors.mode_must_be_changes_comments_or_all")
        return

    if entity == "*":
        wiki_id = "*"
    else:
        wiki = mochi.db.row("select * from wikis where id=?", entity)
        if not wiki:
            # Try resolving as fingerprint
            all_wikis = mochi.db.rows("select id from wikis")
            for w in all_wikis:
                if mochi.entity.fingerprint(w["id"]) == entity:
                    wiki = w
                    break
        if not wiki:
            a.error.label(404, "errors.wiki_not_found")
            return
        wiki_id = wiki["id"]

    # Only the hash is kept, so an already-issued URL cannot be shown again.
    # Report that it exists and let the caller decide: re-issuing silently would
    # break whatever reader is already polling the old URL.
    regenerate = a.input("regenerate") == "1"
    existing = mochi.db.row("select hash from rss where entity=? and mode=?", wiki_id, mode)
    if existing and not regenerate:
        return {"data": {"exists": True}}

    if existing:
        mochi.token.delete(existing["hash"])
        mochi.db.execute("delete from rss where entity=? and mode=?", wiki_id, mode)

    # Create new token, bound to the feed action and this wiki alone. A feed
    # URL is shared casually and lives in reader histories and proxy logs, so
    # it must not also authorise the app's other actions.
    if wiki_id == "*":
        token = mochi.token.create("rss", ["rss"], 0, "rss", "")
    else:
        token = mochi.token.create("rss", ["rss"], 0, ":wiki/rss", wiki_id)
    if not token:
        a.error.label(500, "errors.failed_to_create_token")
        return

    now = mochi.time.now()
    mochi.db.execute("insert into rss (hash, entity, mode, created) values (?, ?, ?, ?)",
        mochi.crypto.hash.sha256(token), wiki_id, mode, now)
    return {"data": {"token": token}}

# Revoke a wiki's RSS access: delete the core token(s) and rss row(s) so the RSS
# URL stops working. The next Copy RSS URL mints a fresh token.
def action_rss_token_revoke(a):
    if not a.user:
        a.error.label(401, "errors.authentication_required")
        return

    entity = a.input("entity")
    if not entity:
        a.error.label(400, "errors.missing_entity_or_mode")
        return

    if entity == "*":
        wiki_id = "*"
    else:
        wiki = mochi.db.row("select * from wikis where id=?", entity)
        if not wiki:
            for w in mochi.db.rows("select id from wikis") or []:
                if mochi.entity.fingerprint(w["id"]) == entity:
                    wiki = w
                    break
        if not wiki:
            a.error.label(404, "errors.wiki_not_found")
            return
        wiki_id = wiki["id"]

    rss_tokens_revoke(wiki_id)
    return {"data": {"ok": True}}

# Per-wiki RSS feed
def action_rss(a):
    wiki = get_wiki(a)
    if not wiki:
        a.error.label(404, "errors.wiki_not_found")
        return

    # Look up mode from token (token also authenticates for private wikis)
    token = a.input("token")
    mode = "changes"
    rss_row = None
    if token:
        rss_row = mochi.db.row("select mode from rss where hash=? and entity=?", mochi.crypto.hash.sha256(token), wiki["id"])
        # The token authorises one wiki. Refuse outright rather than falling
        # through to check_access below, which resolves against the token's
        # issuer and would pass for any wiki that issuer owns.
        if not rss_row:
            a.error.label(403, "errors.not_allowed")
            return
        mode = rss_row["mode"]

    if not rss_row and not check_access(a, wiki["id"], "view"):
        a.error.label(403, "errors.not_allowed")
        return

    wiki_name = wiki["name"]
    fingerprint = mochi.entity.fingerprint(wiki["id"])

    a.header("Content-Type", "application/rss+xml; charset=utf-8")
    origin = a.origin
    a.print('<?xml version="1.0" encoding="UTF-8"?>\n')
    a.print('<rss version="2.0">\n')
    a.print('<channel>\n')
    a.print('<title>' + escape_xml(wiki_name) + '</title>\n')
    a.print('<link>' + escape_xml(origin + wiki_path(fingerprint)) + '</link>\n')
    a.print('<description>' + escape_xml(mochi.app.label("rss.wiki.description", name=wiki_name)) + '</description>\n')

    if mode == "all":
        rows = mochi.db.rows(RSS_CHANGES + " and p.wiki = ? union all " + RSS_COMMENTS + " and c.wiki = ? order by created desc limit 100", wiki["id"], wiki["id"])
    elif mode == "comments":
        rows = mochi.db.rows(RSS_COMMENTS + " and c.wiki = ? order by c.created desc limit 50", wiki["id"])
    else:
        rows = mochi.db.rows(RSS_CHANGES + " and p.wiki = ? order by r.created desc limit 50", wiki["id"])

    if rows:
        a.print('<lastBuildDate>' + mochi.time.local(rows[0]["created"], "rfc822") + '</lastBuildDate>\n')

    for row in rows:
        if row["type"] == "comment":
            title = mochi.app.label("rss.comment", title=row["title"], name=row["name"])
            desc = text_cut(row["description"], 500)
        else:
            title = mochi.app.label("rss.edited", title=row["title"], name=row["name"])
            # revision_comment resolves a system comment, which is stored as
            # {"key": ..., "args": ...} JSON - the feed rendered that JSON
            # verbatim. The fallback was a bare English literal in a feed that
            # is otherwise fully translated.
            desc = revision_comment(row["description"]) if row["description"] else mochi.app.label("rss.version", version=str(row["version"]))

        link = origin + wiki_path(fingerprint, row["slug"])

        a.print('<item>\n')
        a.print('<title>' + escape_xml(title) + '</title>\n')
        a.print('<link>' + escape_xml(link) + '</link>\n')
        a.print('<description>' + escape_xml(desc) + '</description>\n')
        a.print('<pubDate>' + mochi.time.local(row["created"], "rfc822") + '</pubDate>\n')
        a.print('<guid isPermaLink="false">' + escape_xml(row["id"]) + '</guid>\n')
        a.print('</item>\n')

    a.print('</channel>\n')
    a.print('</rss>')

# All wikis RSS feed
def action_rss_all(a):
    # Look up mode from token (token also authenticates for RSS readers)
    token = a.input("token")
    mode = "changes"
    rss_row = None
    if token:
        rss_row = mochi.db.row("select mode from rss where hash=? and entity='*'", mochi.crypto.hash.sha256(token))
        if rss_row:
            mode = rss_row["mode"]

    if not rss_row and not a.user:
        a.error.label(401, "errors.authentication_required")
        return

    a.header("Content-Type", "application/rss+xml; charset=utf-8")
    origin = a.origin
    a.print('<?xml version="1.0" encoding="UTF-8"?>\n')
    a.print('<rss version="2.0">\n')
    a.print('<channel>\n')
    a.print('<title>' + escape_xml(mochi.app.label("rss.all.title")) + '</title>\n')
    a.print('<link>' + escape_xml(origin + "/" + mochi.app.url()) + '</link>\n')
    a.print('<description>' + escape_xml(mochi.app.label("rss.all.description")) + '</description>\n')

    # Build wiki name lookup
    wiki_names = {}
    wiki_fps = {}
    all_wikis = mochi.db.rows("select id, name from wikis")
    for w in all_wikis:
        wiki_names[w["id"]] = w["name"]
        fp = mochi.entity.fingerprint(w["id"])
        if fp:
            wiki_fps[w["id"]] = fp

    if mode == "all":
        rows = mochi.db.rows(RSS_CHANGES + " union all " + RSS_COMMENTS + " order by created desc limit 100")
    elif mode == "comments":
        rows = mochi.db.rows(RSS_COMMENTS + " order by c.created desc limit 50")
    else:
        rows = mochi.db.rows(RSS_CHANGES + " order by r.created desc limit 50")

    if rows:
        a.print('<lastBuildDate>' + mochi.time.local(rows[0]["created"], "rfc822") + '</lastBuildDate>\n')

    for row in rows:
        wiki_id = row["wiki"]
        wiki_name = wiki_names.get(wiki_id) or mochi.app.label("rss.wiki.fallback")
        wiki_fp = wiki_fps.get(wiki_id, wiki_id)

        if row["type"] == "comment":
            title = wiki_name + ": " + mochi.app.label("rss.comment", title=row["title"], name=row["name"])
            desc = text_cut(row["description"], 500)
        else:
            title = wiki_name + ": " + mochi.app.label("rss.edited", title=row["title"], name=row["name"])
            # revision_comment resolves a system comment, which is stored as
            # {"key": ..., "args": ...} JSON - the feed rendered that JSON
            # verbatim. The fallback was a bare English literal in a feed that
            # is otherwise fully translated.
            desc = revision_comment(row["description"]) if row["description"] else mochi.app.label("rss.version", version=str(row["version"]))

        link = origin + wiki_path(wiki_fp, row["slug"])

        a.print('<item>\n')
        a.print('<title>' + escape_xml(title) + '</title>\n')
        a.print('<link>' + escape_xml(link) + '</link>\n')
        a.print('<description>' + escape_xml(desc) + '</description>\n')
        a.print('<pubDate>' + mochi.time.local(row["created"], "rfc822") + '</pubDate>\n')
        a.print('<guid isPermaLink="false">' + escape_xml(row["id"]) + '</guid>\n')
        a.print('</item>\n')

    a.print('</channel>\n')
    a.print('</rss>')

# Generate Open Graph meta tags for wiki pages
def opengraph_wiki(params):
    wiki_id = params.get("entity", "") or params.get("wiki", "")
    page_slug = params.get("page", "")

    # Default values
    og = {
        "title": mochi.app.label("opengraph.fallback.title"),
        "description": mochi.app.label("opengraph.fallback.description"),
        "type": "website"
    }

    # Look up wiki
    if not wiki_id:
        return og

    wiki = mochi.db.row("select * from wikis where id=?", wiki_id)
    if not wiki:
        return og

    # OpenGraph runs in the owner's database context with no caller identity, so
    # a private wiki must leak
    # nothing, not even its name. mochi.access.check(None, ...) directly -
    # check_access() would pass via the
    # thread-local owner - and not entity privacy, which is private on every
    # replica regardless of the source.
    if not mochi.access.check(None, "wiki/" + wiki["id"], "view"):
        return og

    og["title"] = wiki["name"]
    og["description"] = mochi.app.label("opengraph.wiki.description", name=wiki["name"])

    # If specific page requested, use page content
    if page_slug:
        page = mochi.db.row("select * from pages where wiki=? and page=? and deleted=0", wiki["id"], page_slug)
        if page:
            og["type"] = "article"
            og["title"] = page["title"] + " - " + wiki["name"]

            # Use first 200 chars of content as description, stripping markdown
            content = page.get("content", "")
            if content:
                # Bound first: the result is truncated to 200 characters anyway,
                # and the link-stripping loop below is O(links x length) over a
                # page that can reach 1MB, on the anonymous crawler path.
                desc = text_cut(content, 4000)
                # Remove headers
                lines = []
                for line in desc.split("\n"):
                    if not line.startswith("#"):
                        lines.append(line)
                desc = " ".join(lines)
                # Remove links [text](url) -> text
                while "[" in desc and "](" in desc:
                    start = desc.find("[")
                    mid = desc.find("](", start)
                    end = desc.find(")", mid)
                    if start >= 0 and mid > start and end > mid:
                        link_text = desc[start+1:mid]
                        desc = desc[:start] + link_text + desc[end+1:]
                    else:
                        break
                # Remove bold/italic markers
                desc = desc.replace("**", "").replace("__", "").replace("*", "").replace("_", "")
                # Remove code blocks
                desc = desc.replace("`", "")
                # Collapse whitespace
                desc = " ".join(desc.split())
                # Truncate
                desc = text_cut(desc, 200)
                if desc:
                    og["description"] = desc

    return og

def text_cut(s, n):
    """s within n codepoints, an ellipsis marking a cut. It reads no further
    than it keeps, as s can be a whole page."""
    points = []
    for c in s.codepoints():
        if len(points) > n:
            break
        points.append(c)
    if len(points) <= n:
        return s
    return "".join(points[:max(n - 1, 0)]).rstrip() + "…"
