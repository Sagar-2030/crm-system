const { randomUUID } = require('crypto');
const { connectDB } = require('../config/db');
const bcrypt = require('bcryptjs');
const { getTenantId } = require('../config/tenantContext');

const definitions = {};
const camelToSnake = (value) => value.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
const snakeToCamel = (value) => value.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
const quote = (value) => `"${value.replace(/"/g, '""')}"`;
const tenantModelNames = new Set(['Lead', 'Contact', 'Task', 'Activity', 'ContactActivity', 'Purchase', 'WorkspaceSetting', 'Deal', 'DealActivity', 'DealStageHistory', 'Pipeline', 'PipelineStage']);

function scopedFilter(Model, filter = {}) {
  if (!Model.tenantScoped) return filter;
  const organizationId = getTenantId();
  if (!organizationId) throw new Error(`Organization context required for ${Model.modelName}`);
  if (filter.organizationId && String(filter.organizationId) !== organizationId) throw new Error('Cross-organization query rejected');
  return { ...filter, organizationId };
}

const decode = (row, Model) => {
  if (!row) return null;
  const result = {};
  Object.entries(row).forEach(([key, value]) => {
    const alias = Model && Object.entries(Model.fields || {}).find(([, column]) => column === key)?.[0];
    const field = key === 'id' ? '_id' : alias || snakeToCamel(key);
    if (field === 'tags' && typeof value === 'string') {
      try { result[field] = JSON.parse(value); } catch { result[field] = []; }
    } else if (['isActive', 'emailVerified'].includes(field)) result[field] = Boolean(value);
    else result[field] = typeof value === 'string' && ['monthlySalesTarget', 'dealValue', 'probability', 'lifetimeValue', 'monthlyRecurringRevenue', 'amount'].includes(field) ? Number(value) : value;
  });
  if (result._id) result.id = result._id;
  return result;
};

function clean(value, Model) {
  const row = {};
  for (const [key, item] of Object.entries(value)) {
    if (key.startsWith('_') || ['id', 'createdAt', 'updatedAt', 'score'].includes(key) || typeof item === 'function') continue;
    row[Model.fields[key] || camelToSnake(key)] = item === undefined ? null : item;
  }
  return row;
}

function resolveField(Model, key) {
  const config = definitions[Model.modelName];
  if (key === '_id' || key === 'id') return 'id';
  const column = config.fields[key] || camelToSnake(key);
  if (!/^[a-z_]+$/.test(column) || !config.columns.includes(column)) throw new Error(`Unsupported ${Model.modelName} field`);
  return column;
}

function whereSql(Model, filter = {}, params = []) {
  const clauses = [];
  const add = (key, value) => {
    if (key === '$or' || key === '$and') {
      const nested = (value || []).map((item) => whereSql(Model, item, params)).filter(Boolean);
      if (nested.length) clauses.push(`(${nested.join(key === '$or' ? ' OR ' : ' AND ')})`);
      return;
    }
    const column = quote(resolveField(Model, key));
    if (value instanceof RegExp) {
      const literal = value.source.replace(/\\(.)/g, '$1').replace(/[%_]/g, '\\$&');
      params.push(`%${literal}%`);
      clauses.push(`${column} LIKE $${params.length} ESCAPE '\\' COLLATE NOCASE`);
      return;
    }
    if (value === null) { clauses.push(`${column} IS NULL`); return; }
    if (Array.isArray(value)) { params.push(value); clauses.push(`${column} = ANY($${params.length})`); return; }
    if (!value || typeof value !== 'object' || value instanceof Date) { params.push(value); clauses.push(`${column} = $${params.length}`); return; }
    for (const [op, operand] of Object.entries(value)) {
      if (op === '$in') { if (!operand.length) clauses.push('FALSE'); else { params.push(operand); clauses.push(`${column} = ANY($${params.length})`); } }
      else if (op === '$ne') { if (operand === null) clauses.push(`${column} IS NOT NULL`); else { params.push(operand); clauses.push(`${column} <> $${params.length}`); } }
      else if (op === '$gte' || op === '$gt' || op === '$lte' || op === '$lt') { params.push(operand); const opSql = { $gte: '>=', $gt: '>', $lte: '<=', $lt: '<' }[op]; clauses.push(`${column} ${opSql} $${params.length}`); }
      else if (op === '$exists') clauses.push(operand ? `${column} IS NOT NULL` : `${column} IS NULL`);
    }
  };
  Object.entries(filter || {}).forEach(([key, value]) => add(key, value));
  return clauses.join(' AND ');
}

class SqlDocument {
  constructor(Model, data = {}) {
    Object.defineProperty(this, '_model', { value: Model, enumerable: false });
    Object.defineProperty(this, '_persisted', { value: Boolean(data._persisted), writable: true, enumerable: false });
    Object.assign(this, Model.defaults || {}, data);
    if (!this._id) { this._id = this.id || randomUUID(); this.id = this._id; }
  }
  async save() {
    const Model = this._model;
    if (Model.tenantScoped) {
      const organizationId = getTenantId();
      if (!organizationId || (this.organizationId && String(this.organizationId) !== organizationId)) throw new Error('Cross-organization write rejected');
      this.organizationId = organizationId;
    }
    const db = await connectDB();
    if (typeof this.email === 'string') this.email = this.email.trim().toLowerCase();
    if (typeof this.username === 'string') this.username = this.username.trim().toLowerCase();
    if (Model.modelName === 'User' && this.password && !String(this.password).startsWith('$2')) this.password = await bcrypt.hash(this.password, 12);
    const row = clean(this, Model);
    const columns = Object.keys(row);
    const existing = this._persisted;
    if (existing) {
      const set = columns.filter((c) => c !== 'created_at').map((c, i) => `${quote(c)}=$${i + 1}`).join(', ');
      const vals = columns.filter((c) => c !== 'created_at').map((c) => row[c]);
      vals.push(this._id);
      let where = `id=$${vals.length}`;
      if (Model.tenantScoped) { vals.push(getTenantId()); where += ` AND organization_id=$${vals.length}`; }
      const result = await db.query(`UPDATE ${quote(Model.table)} SET ${set}, updated_at=NOW() WHERE ${where} RETURNING *`, vals);
      if (!result.rows[0]) throw new Error('Record not found');
      Object.assign(this, decode(result.rows[0], Model));
      this._persisted = true;
    } else {
      const dbCols = ['id', ...columns];
      const vals = [this._id, ...columns.map((c) => row[c])];
      if (this.createdAt) { dbCols.push('created_at'); vals.push(this.createdAt); }
      const result = await db.query(`INSERT INTO ${quote(Model.table)} (${dbCols.map(quote).join(',')}) VALUES (${vals.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, vals);
      Object.assign(this, decode(result.rows[0], Model));
      this._persisted = true;
    }
    return this;
  }
  async populate(spec, _select) {
    const Model = this._model;
    for (const item of (Array.isArray(spec) ? spec : [spec])) {
      const path = typeof item === 'string' ? item : item.path;
      const relation = (Model.relations || {})[path];
      if (!relation || !this[path]) continue;
      const Target = require(`./${relation.model}`);
      const target = await Target.findById(this[path]);
      const fields = typeof item === 'string' ? _select : item.select;
      if (target && fields) { const keys = fields.split(/\s+/).filter(Boolean); for (const key of Object.keys(target)) if (!keys.includes(key) && !['_id', 'id'].includes(key)) delete target[key]; }
      this[path] = target;
    }
    return this;
  }
  async deleteOne() { const db = await connectDB(); const scoped = this._model.tenantScoped; await db.query(`DELETE FROM ${quote(this._model.table)} WHERE id=$1${scoped ? ' AND organization_id=$2' : ''}`, scoped ? [this._id, getTenantId()] : [this._id]); }
  toJSON() {
    const result = { ...this };
    delete result._model;
    if (this._model.modelName === 'Lead') result.score = this.score;
    if (this._model.modelName === 'User') { delete result.password; delete result.tokenVersion; }
    return result;
  }
}

class Query {
  constructor(Model, filter = {}, one = false) { this.Model = Model; this.filter = filter; this.one = one; this.sortBy = {}; this.offset = 0; this.max = null; this.populates = []; }
  select() { return this; }
  populate(path, select) { this.populates.push(typeof path === 'string' ? { path, select } : path); return this; }
  sort(order) { this.sortBy = order || {}; return this; }
  skip(n) { this.offset = Number(n) || 0; return this; }
  limit(n) { this.max = Number(n); return this; }
  distinct(field) { this.distinctField = field; return this; }
  async exec() {
    const Model = this.Model;
    const params = [];
    const where = whereSql(Model, scopedFilter(Model, this.filter), params);
    if (this.distinctField) {
      const result = await (await connectDB()).query(`SELECT DISTINCT ${quote(resolveField(Model, this.distinctField))} AS value FROM ${quote(Model.table)}${where ? ` WHERE ${where}` : ''}`, params);
      return result.rows.map((row) => row.value);
    }
    const sorts = Object.entries(this.sortBy).map(([key, dir]) => `${quote(resolveField(Model, key))} ${Number(dir) < 0 ? 'DESC' : 'ASC'} NULLS LAST`);
    let sql = `SELECT * FROM ${quote(Model.table)}${where ? ` WHERE ${where}` : ''}${sorts.length ? ` ORDER BY ${sorts.join(', ')}` : ''}`;
    if (this.max !== null) { params.push(this.max); sql += ` LIMIT $${params.length}`; }
    if (this.offset) { params.push(this.offset); sql += ` OFFSET $${params.length}`; }
    const result = await (await connectDB()).query(sql, params);
    const docs = result.rows.map((row) => new Model({ ...decode(row, Model), _persisted: true }));
    for (const doc of docs) for (const populate of this.populates) await doc.populate(populate);
    return this.one ? docs[0] || null : docs;
  }
  then(resolve, reject) { return this.exec().then(resolve, reject); }
}

function defineModel(modelName, table, fields, defaults = {}, relations = {}) {
  class Model extends SqlDocument {
    constructor(data) { super(Model, data); }
    static find(filter = {}) { return new Query(Model, filter); }
    static findOne(filter = {}) { return new Query(Model, filter, true); }
    static findById(id) { return new Query(Model, { _id: id }, true); }
    static async create(data) { return new Model(data).save(); }
    static async insertMany(items) { const docs = []; for (const item of items) docs.push(await new Model(item).save()); return docs; }
    static async countDocuments(filter = {}) { const p = []; const w = whereSql(Model, scopedFilter(Model, filter), p); const r = await (await connectDB()).query(`SELECT COUNT(*)::int AS count FROM ${quote(table)}${w ? ` WHERE ${w}` : ''}`, p); return r.rows[0].count; }
    static async exists(filter = {}) { return (await Model.findOne(filter)) !== null; }
    static async deleteMany(filter = {}) { const p=[]; const w=whereSql(Model, scopedFilter(Model, filter), p); const r=await (await connectDB()).query(`DELETE FROM ${quote(table)}${w ? ` WHERE ${w}` : ''}`,p); return { deletedCount: r.rowCount }; }
    static async updateMany(filter = {}, update = {}) { const sets=update.$set || {}; const unset=update.$unset || {}; const vals=[]; const parts=[]; for (const [k,v] of Object.entries(sets)) { vals.push(v); parts.push(`${quote(resolveField(Model,k))}=$${vals.length}`); } for (const k of Object.keys(unset)) parts.push(`${quote(resolveField(Model,k))}=NULL`); if (!parts.length) return { modifiedCount: 0 }; parts.push('updated_at=NOW()'); const w=whereSql(Model,scopedFilter(Model,filter),vals); const r=await (await connectDB()).query(`UPDATE ${quote(table)} SET ${parts.join(', ')}${w ? ` WHERE ${w}` : ''}`,vals); return { modifiedCount:r.rowCount }; }
    static async findByIdAndUpdate(id, update = {}, options = {}) { let doc=await Model.findById(id); if (!doc && options.upsert) doc=new Model({ ...(update.$setOnInsert || {}) }); if (!doc) return null; Object.assign(doc,update.$set || {}); await doc.save(); return doc; }
    static async findOneAndUpdate(filter, update = {}, options = {}) { let doc=await Model.findOne(filter); if (!doc && options.upsert) doc=new Model({ ...(update.$setOnInsert || {}) }); if (!doc) return null; Object.assign(doc,update.$set || {}); await doc.save(); return doc; }
    static async aggregate(pipeline = []) { let rows=(await Model.find()).map((x)=>({...x})); for (const stage of pipeline) { if(stage.$match) rows=rows.filter((row)=>matches(row,stage.$match)); else if(stage.$sort) rows.sort((a,b)=>{ for(const [k,d] of Object.entries(stage.$sort)){const av=pathValue(a,k),bv=pathValue(b,k);if(av<bv)return -d;if(av>bv)return d;} return 0; }); else if(stage.$group){const groups=new Map();for(const row of rows){const id=evaluate(row,stage.$group._id);const key=JSON.stringify(id);if(!groups.has(key))groups.set(key,{_id:id});const g=groups.get(key);for(const [field,expr] of Object.entries(stage.$group)){if(field==='_id')continue;const op=Object.keys(expr)[0];const value=expr[op];if(op==='$sum')g[field]=(g[field]||0)+Number(evaluate(row,value)||0);else if(op==='$avg'){g[`${field}__sum`]=(g[`${field}__sum`]||0)+Number(evaluate(row,value)||0);g[`${field}__count`]=(g[`${field}__count`]||0)+1;g[field]=g[`${field}__sum`]/g[`${field}__count`];}}}rows=[...groups.values()];}} return rows; }
  }
  if (tenantModelNames.has(modelName)) fields.organizationId = 'organization_id';
  Model.modelName=modelName; Model.table=table; Model.fields=fields; Model.columns=['id',...Object.values(fields),'created_at','updated_at']; Model.defaults=defaults; Model.relations=relations; Model.tenantScoped=tenantModelNames.has(modelName); definitions[modelName]=Model;
  return Model;
}

function pathValue(row, path) { return path.split('.').reduce((v,k)=>v?.[k],row); }
function matches(row, filter) { return Object.entries(filter).every(([key,wanted])=>{if(key==='$or')return wanted.some(f=>matches(row,f));if(key==='$and')return wanted.every(f=>matches(row,f));const got=pathValue(row,key);if(wanted instanceof RegExp)return wanted.test(String(got||''));if(wanted&&typeof wanted==='object'&&!(wanted instanceof Date)&&!Array.isArray(wanted))return Object.entries(wanted).every(([op,v])=>op==='$in'?v.includes(got):op==='$ne'?got!==v:op==='$gte'?new Date(got)>=new Date(v):op==='$gt'?new Date(got)>new Date(v):op==='$lte'?new Date(got)<=new Date(v):op==='$lt'?new Date(got)<new Date(v):op==='$exists'?(v?got!=null:got==null):true);return String(got??'')===String(wanted??'');}); }
function evaluate(row, expr) { if(typeof expr==='string'&&expr.startsWith('$'))return pathValue(row,expr.slice(1)); if(Array.isArray(expr))return expr.map((item)=>evaluate(row,item)); if(!expr||typeof expr!=='object'||expr instanceof Date)return expr; const [op,val]=Object.entries(expr)[0]||[]; if(op==='$year')return new Date(evaluate(row,val)).getFullYear(); if(op==='$month')return new Date(evaluate(row,val)).getMonth()+1; if(op==='$ifNull')return evaluate(row,val[0])??evaluate(row,val[1]); if(op==='$eq')return evaluate(row,val[0])===evaluate(row,val[1]); if(op==='$in')return evaluate(row,val[1]).includes(evaluate(row,val[0])); if(op==='$not')return !evaluate(row,val[0]); if(op==='$cond')return evaluate(row,val[0])?evaluate(row,val[1]):evaluate(row,val[2]); if(op==='$multiply')return val.map(x=>Number(evaluate(row,x)||0)).reduce((a,b)=>a*b,1); if(op==='$divide')return Number(evaluate(row,val[0])||0)/Number(evaluate(row,val[1])||1); return Object.fromEntries(Object.entries(expr).map(([k,v])=>[k,evaluate(row,v)])); }

module.exports = defineModel;
