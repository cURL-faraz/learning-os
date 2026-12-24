import { receivePush } from "@/content";
import { syncAfterRefresh, takeExchangePush } from "@/sync";

/** GitHub calls this after a push to the vault or to the exchange. Both sign with the same secret. */
export const POST = (request: Request) => receivePush(request, { onOther: takeExchangePush, onRefresh: syncAfterRefresh });
