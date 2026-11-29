import {
    Handler, PRIV, Types, param, Context,
} from 'hydrooj';
import { oi33Model } from '../model';
import { checkOi33Executive, checkUserFlag } from './utils';

class TokenListHandler extends Handler {
    async get() {
        const role = await checkUserFlag(this.user._id);
        const isAdmin = role >= 2;
        const canManage = role >= 3;
        const tokens = isAdmin
            ? await oi33Model.getAllActiveTokens()
            : await oi33Model.getTokensByUid(this.user._id);
        this.response.template = 'oi33_tokens.html';
        this.response.body = { tokens, isAdmin, canManage };
    }
}

class TokenCreateHandler extends Handler {
    @param('name', Types.String)
    @param('domains', Types.String, true)
    @param('expires', Types.String, true)
    @param('uid', Types.Int, true)
    @param('writeDaily', Types.Boolean)
    async post(domainId: string, name: string, domains = '', expires = '', uid?: number, writeDaily = false) {
        await checkOi33Executive(this.user._id);
        const targetUid = uid || this.user._id;
        const domainList = domains.trim()
            ? domains.split(',').map((d: string) => d.trim()).filter(Boolean)
            : ['*'];
        const expiresAt = expires ? new Date(expires) : undefined;
        const scopes: any[] = ['read', ...(writeDaily ? ['daily:write'] : [])];
        const { _id, rawToken } = await oi33Model.createToken(targetUid, name, domainList, expiresAt, scopes);
        this.response.template = 'oi33_tokens.html';
        this.response.body = {
            tokens: await oi33Model.getAllActiveTokens(),
            newToken: rawToken,
            newTokenId: _id,
            isAdmin: true,
            canManage: true,
        };
    }
}

class TokenDeleteHandler extends Handler {
    @param('id', Types.String)
    async post(domainId: string, id: string) {
        await checkOi33Executive(this.user._id);
        await oi33Model.deleteToken(id);
        this.response.redirect = '/oi33/tokens';
    }
}

export async function apply(ctx: Context) {
    ctx.Route('oi33_tokens', '/oi33/tokens', TokenListHandler, PRIV.PRIV_USER_PROFILE);
    ctx.Route('oi33_token_create', '/oi33/tokens/create', TokenCreateHandler, PRIV.PRIV_USER_PROFILE);
    ctx.Route('oi33_token_delete', '/oi33/tokens/:id/delete', TokenDeleteHandler, PRIV.PRIV_USER_PROFILE);
}
