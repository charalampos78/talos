import { q, one, many } from '../db.js';
import { config } from '../config.js';
import { fileUrl } from './storage.js';

export const publicUser = (u) => u && ({ id: u.id, username: u.username, display_name: u.display_name, bio: u.bio, avatar_url: u.avatar_url });

export function publicApp(a, viewer) {
  if (!a) return null;
  const out = {
    id: a.id, slug: a.slug, name: a.name, tagline: a.tagline, description: a.description, icon: a.icon,
    icon_url: fileUrl(a.icon_upload_id),
    tags: a.tags, visibility: a.visibility, runtime: a.runtime, status: a.status,
    url: config.appUrl(a), created_at: a.created_at, updated_at: a.updated_at,
    star_count: Number(a.star_count ?? 0), starred: !!a.starred,
    owner: a.owner_username ? { username: a.owner_username, display_name: a.owner_display_name, avatar_url: a.owner_avatar_url } : undefined,
  };
  if (viewer && viewer.id === a.owner_id) out.env_keys = Object.keys(a.env || {});
  return out;
}

const APP_SELECT = (viewerParam) => `
  SELECT a.*, u.username AS owner_username, u.display_name AS owner_display_name, u.avatar_url AS owner_avatar_url,
    (SELECT count(*) FROM app_stars s WHERE s.app_id=a.id) AS star_count,
    EXISTS(SELECT 1 FROM app_stars s WHERE s.app_id=a.id AND s.user_id=${viewerParam}) AS starred
  FROM apps a JOIN users u ON u.id=a.owner_id`;

export async function getAppBySlug(slug, viewer) {
  const a = await one(`${APP_SELECT('$2')} WHERE a.slug=$1`, [slug, viewer?.id ?? 0]);
  if (!a) return null;
  if (a.visibility === 'private' && a.owner_id !== viewer?.id) return null;
  return a;
}

export async function listApps({ viewer, sort = 'trending', search, tag, owner, limit = 30, offset = 0 }) {
  const where = [`a.current_deployment_id IS NOT NULL`];
  const params = [viewer?.id ?? 0];
  if (owner) {
    params.push(owner);
    where.push(`u.username=$${params.length}`);
    where.push(`(a.visibility='public' OR a.owner_id=$1)`);
  } else where.push(`a.visibility='public'`);
  if (search) { params.push(`%${search}%`); where.push(`(a.name ILIKE $${params.length} OR a.tagline ILIKE $${params.length} OR a.description ILIKE $${params.length})`); }
  if (tag) { params.push(tag); where.push(`$${params.length} = ANY(a.tags)`); }
  const order = {
    trending: `(SELECT count(*) FROM app_stars s WHERE s.app_id=a.id AND s.created_at > now() - interval '14 days') DESC, a.updated_at DESC`,
    top: `star_count DESC, a.created_at DESC`,
    new: `a.created_at DESC`,
  }[sort] || 'a.created_at DESC';
  params.push(Math.min(limit, 100), offset);
  return many(`${APP_SELECT('$1')} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
}

export async function myApps(user) {
  return many(`${APP_SELECT('$1')} WHERE a.owner_id=$1 ORDER BY a.updated_at DESC`, [user.id]);
}

export async function toggleStar(app, user, on) {
  if (on) await q(`INSERT INTO app_stars (app_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [app.id, user.id]);
  else await q(`DELETE FROM app_stars WHERE app_id=$1 AND user_id=$2`, [app.id, user.id]);
}

// ---------- posts / feed ----------

const POST_SELECT = `
  SELECT p.*, u.username, u.display_name, u.avatar_url,
    a.slug AS app_slug, a.custom_domain AS app_custom_domain, a.name AS app_name, a.icon AS app_icon, a.icon_upload_id AS app_icon_upload_id, a.tagline AS app_tagline, a.visibility AS app_visibility,
    (SELECT count(*) FROM post_likes l WHERE l.post_id=p.id)::int AS like_count,
    (SELECT count(*) FROM comments c WHERE c.post_id=p.id)::int AS comment_count,
    EXISTS(SELECT 1 FROM post_likes l WHERE l.post_id=p.id AND l.user_id=$1) AS liked,
    (SELECT coalesce(json_agg(up.id ORDER BY up.created_at), '[]') FROM uploads up WHERE up.post_id=p.id AND up.deleted_at IS NULL) AS image_ids
  FROM posts p JOIN users u ON u.id=p.author_id LEFT JOIN apps a ON a.id=p.app_id`;

export function shapePost(p) {
  return {
    id: p.id, kind: p.kind, body: p.body, created_at: p.created_at,
    author: { username: p.username, display_name: p.display_name, avatar_url: p.avatar_url },
    app: p.app_slug && p.app_visibility !== 'private' ? { slug: p.app_slug, name: p.app_name, icon: p.app_icon, icon_url: fileUrl(p.app_icon_upload_id), tagline: p.app_tagline, url: config.appUrl({ slug: p.app_slug, custom_domain: p.app_custom_domain }) } : null,
    images: (p.image_ids || []).map((id) => ({ id, url: fileUrl(id) })),
    like_count: p.like_count, comment_count: p.comment_count, liked: p.liked,
  };
}

export async function feed({ viewer, scope = 'everyone', username, appSlug, before, limit = 30 }) {
  const params = [viewer?.id ?? 0];
  const where = [];
  if (scope === 'following' && viewer) where.push(`(p.author_id=$1 OR p.author_id IN (SELECT followee_id FROM follows WHERE follower_id=$1))`);
  if (username) { params.push(username); where.push(`u.username=$${params.length}`); }
  if (appSlug) { params.push(appSlug); where.push(`a.slug=$${params.length}`); }
  if (before) { params.push(before); where.push(`p.id < $${params.length}`); }
  params.push(Math.min(limit, 100));
  const rows = await many(`${POST_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.id DESC LIMIT $${params.length}`, params);
  return rows.map(shapePost);
}

export async function createPost(user, { body, appId = null, kind = 'post', imageIds = [] }) {
  body = String(body || '').trim();
  if (!body) throw Object.assign(new Error('Post body is required'), { status: 400 });
  if (body.length > 5000) throw Object.assign(new Error('Post is too long (5000 chars max)'), { status: 400 });
  const p = await one(`INSERT INTO posts (author_id, app_id, kind, body) VALUES ($1,$2,$3,$4) RETURNING id`, [user.id, appId, kind, body]);
  if (imageIds.length) await q(`UPDATE uploads SET post_id=$1 WHERE id = ANY($2::uuid[]) AND owner_id=$3 AND kind='post_image' AND post_id IS NULL`, [p.id, imageIds, user.id]);
  return shapePost(await one(`${POST_SELECT} WHERE p.id=$2`, [user.id, p.id]));
}

export const getPost = async (id, viewer) => {
  const p = await one(`${POST_SELECT} WHERE p.id=$2`, [viewer?.id ?? 0, id]);
  return p ? { raw: p, post: shapePost(p) } : null;
};

export async function toggleLike(postId, user, on) {
  if (on) await q(`INSERT INTO post_likes (post_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [postId, user.id]);
  else await q(`DELETE FROM post_likes WHERE post_id=$1 AND user_id=$2`, [postId, user.id]);
}

export async function listComments(postId) {
  return many(`SELECT c.id, c.body, c.created_at, u.username, u.display_name, u.avatar_url
               FROM comments c JOIN users u ON u.id=c.author_id WHERE c.post_id=$1 ORDER BY c.id`, [postId]);
}

export async function addComment(postId, user, body) {
  body = String(body || '').trim();
  if (!body || body.length > 2000) throw Object.assign(new Error('Comment must be 1-2000 chars'), { status: 400 });
  return one(`INSERT INTO comments (post_id, author_id, body) VALUES ($1,$2,$3) RETURNING id, body, created_at`, [postId, user.id, body]);
}

// ---------- people ----------

export async function getProfile(username, viewer) {
  const u = await one(`SELECT id, username, display_name, bio, avatar_url, created_at,
      (SELECT count(*) FROM follows WHERE followee_id=users.id)::int AS followers,
      (SELECT count(*) FROM follows WHERE follower_id=users.id)::int AS following,
      EXISTS(SELECT 1 FROM follows WHERE follower_id=$2 AND followee_id=users.id) AS is_following
    FROM users WHERE username=$1`, [username, viewer?.id ?? 0]);
  return u;
}

export async function setFollow(viewer, username, on) {
  const target = await one(`SELECT id FROM users WHERE username=$1`, [username]);
  if (!target) throw Object.assign(new Error('User not found'), { status: 404 });
  if (target.id === viewer.id) throw Object.assign(new Error("You can't follow yourself"), { status: 400 });
  if (on) await q(`INSERT INTO follows VALUES ($1,$2) ON CONFLICT DO NOTHING`, [viewer.id, target.id]);
  else await q(`DELETE FROM follows WHERE follower_id=$1 AND followee_id=$2`, [viewer.id, target.id]);
}
