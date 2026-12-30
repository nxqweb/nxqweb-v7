/* The hosted database loads "safeupdate" for every web request: an UPDATE or DELETE without a WHERE is refused, also inside a function. This does the same on the local copy, in the
   same place (right after a statement is understood) and with the same words. Built by hosted-rules.mjs into the local Postgres, used by nothing else. */
#include "postgres.h"
#include "fmgr.h"
#include "nodes/parsenodes.h"
#include "nodes/primnodes.h"
#include "parser/analyze.h"

PG_MODULE_MAGIC;
void _PG_init(void);
static post_parse_analyze_hook_type before = NULL;

static void look(Query *query)
{
	ListCell   *cell;

	if (query->cteList) foreach(cell, query->cteList)
	{
		CommonTableExpr *part = (CommonTableExpr *) lfirst(cell);
		if (part->ctequery && IsA(part->ctequery, Query)) look((Query *) part->ctequery);
	}
	if (query->jointree && query->jointree->quals == NULL)
	{
		if (query->commandType == CMD_DELETE) ereport(ERROR, (errcode(ERRCODE_CARDINALITY_VIOLATION), errmsg("DELETE requires a WHERE clause")));
		if (query->commandType == CMD_UPDATE) ereport(ERROR, (errcode(ERRCODE_CARDINALITY_VIOLATION), errmsg("UPDATE requires a WHERE clause")));
	}
}

static void after_reading(ParseState *pstate, Query *query, JumbleState *jstate)
{
	if (before) before(pstate, query, jstate);
	look(query);
}

void _PG_init(void)
{
	before = post_parse_analyze_hook;
	post_parse_analyze_hook = after_reading;
}
