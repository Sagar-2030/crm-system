const { randomUUID } = require('crypto');
const Pipeline = require('../models/Pipeline');
const PipelineStage = require('../models/PipelineStage');
const { connectDB } = require('../config/db');
const { ApiError, asyncHandler } = require('../middleware/error');
const { assertId } = require('../utils/helpers');

const baseStages = [
  ['New', 10, '#738198', 'open'], ['Contacted', 20, '#4e8de6', 'open'],
  ['Qualified', 40, '#765be8', 'open'], ['Proposal', 60, '#9b64d8', 'open'],
  ['Negotiation', 80, '#d59038', 'open'], ['Won', 100, '#16845e', 'won'], ['Lost', 0, '#c24659', 'lost'],
];

exports.list = asyncHandler(async (_req, res) => {
  const pipelines = await Pipeline.find().sort({ createdAt: 1, name: 1 });
  const stages = await PipelineStage.find().sort({ position: 1 });
  res.json({ pipelines: pipelines.map((pipeline) => ({ ...pipeline.toJSON(), stages: stages.filter((stage) => stage.pipeline === pipeline._id) })) });
});

exports.create = asyncHandler(async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 80) throw new ApiError(400, 'Pipeline name is required and must be 80 characters or fewer');
  if (await Pipeline.exists({ name })) throw new ApiError(409, 'A pipeline with this name already exists');
  const db = await connectDB();
  const { pipeline, stages } = await db.transaction(async () => {
    const pipeline = await Pipeline.create({ name, description: typeof req.body.description === 'string' ? req.body.description.trim().slice(0, 500) : '', createdBy: req.user._id });
    const stages = [];
    for (const [position, [stageName, probability, color, outcome]] of baseStages.entries()) {
      stages.push(await PipelineStage.create({ pipeline: pipeline._id, name: stageName, position, probability, color, outcome }));
    }
    return { pipeline, stages };
  });
  res.status(201).json({ pipeline: { ...pipeline.toJSON(), stages } });
});

exports.reorderStages = asyncHandler(async (req, res) => {
  const pipelineId = req.params.id;
  assertId(pipelineId, 'pipeline id');
  const pipeline = await Pipeline.findById(pipelineId);
  if (!pipeline) throw new ApiError(404, 'Pipeline not found');
  const stageIds = req.body?.stageIds;
  if (!Array.isArray(stageIds) || stageIds.length < 2 || stageIds.length > 20 || new Set(stageIds).size !== stageIds.length) throw new ApiError(400, 'Provide the ordered stage IDs for this pipeline');
  stageIds.forEach((id) => assertId(id, 'stage id'));
  const stages = await PipelineStage.find({ pipeline: pipelineId });
  if (stages.length !== stageIds.length || stages.some((stage) => !stageIds.includes(stage._id))) throw new ApiError(400, 'Stage order must include every stage in this pipeline exactly once');
  const outcomes = stageIds.map((id) => stages.find((stage) => stage._id === id).outcome);
  const outcomeOrder = outcomes.map((outcome) => ({ open: 0, won: 1, lost: 2 }[outcome] ?? 0));
  if (outcomeOrder.some((rank, index) => index > 0 && rank < outcomeOrder[index - 1])) throw new ApiError(400, 'Won and Lost stages must remain after open stages, with Won before Lost');
  const db = await connectDB();
  await db.transaction(async () => {
    for (const [position, id] of stageIds.entries()) {
      const stage = stages.find((item) => item._id === id);
      stage.position = 1000 + position;
      await stage.save();
    }
    for (const [position, id] of stageIds.entries()) {
      const stage = stages.find((item) => item._id === id);
      stage.position = position;
      await stage.save();
    }
  });
  res.json({ stages: stages.sort((a, b) => a.position - b.position) });
});

exports.configureStages = asyncHandler(async (req, res) => {
  const pipelineId = req.params.id;
  assertId(pipelineId, 'pipeline id');
  const pipeline = await Pipeline.findById(pipelineId);
  if (!pipeline) throw new ApiError(404, 'Pipeline not found');
  const stageIds = req.body?.stageIds;
  const configs = req.body?.stages;
  if (!Array.isArray(stageIds) || stageIds.length < 2 || stageIds.length > 20 || new Set(stageIds).size !== stageIds.length || !Array.isArray(configs) || configs.length !== stageIds.length) throw new ApiError(400, 'Provide settings for every pipeline stage');
  stageIds.forEach((id) => assertId(id, 'stage id'));
  const existing = await PipelineStage.find({ pipeline: pipelineId });
  if (existing.length !== stageIds.length || existing.some((stage) => !stageIds.includes(stage._id))) throw new ApiError(400, 'Stage settings must include every stage in this pipeline exactly once');
  const configById = new Map(configs.map((config) => [config?.stageId, config]));
  if (configById.size !== stageIds.length || stageIds.some((id) => !configById.has(id))) throw new ApiError(400, 'Each stage needs a unique stage ID');
  const normalizedNames = [];
  for (const id of stageIds) {
    const config = configById.get(id);
    if (typeof config.name !== 'string' || !config.name.trim() || config.name.trim().length > 40) throw new ApiError(400, 'Stage name is required and must be 40 characters or fewer');
    if (!Number.isFinite(Number(config.probability)) || Number(config.probability) < 0 || Number(config.probability) > 100) throw new ApiError(400, 'Stage probability must be between 0 and 100');
    if (typeof config.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(config.color)) throw new ApiError(400, 'Stage color must be a six-digit hex color');
    normalizedNames.push(config.name.trim().toLocaleLowerCase());
  }
  if (new Set(normalizedNames).size !== normalizedNames.length) throw new ApiError(409, 'Stage names must be unique within this pipeline');
  const stageById = new Map(existing.map((stage) => [stage._id, stage]));
  const ranks = stageIds.map((id) => ({ open: 0, won: 1, lost: 2 }[stageById.get(id).outcome] ?? 0));
  if (ranks.some((rank, index) => index > 0 && rank < ranks[index - 1])) throw new ApiError(400, 'Won and Lost stages must remain after open stages, with Won before Lost');
  const db = await connectDB();
  await db.transaction(async () => {
    for (const [position, id] of stageIds.entries()) {
      const stage = stageById.get(id);
      stage.name = `__phase5_tmp_${randomUUID()}`;
      stage.position = 1000 + position;
      await stage.save();
    }
    for (const [position, id] of stageIds.entries()) {
      const stage = stageById.get(id);
      const config = configById.get(id);
      stage.name = config.name.trim();
      stage.position = position;
      stage.probability = Number(config.probability);
      stage.color = config.color;
      await stage.save();
    }
  });
  res.json({ stages: stageIds.map((id) => stageById.get(id)) });
});

exports.updateStage = asyncHandler(async (req, res) => {
  assertId(req.params.id, 'pipeline id');
  assertId(req.params.stageId, 'stage id');
  const stage = await PipelineStage.findOne({ _id: req.params.stageId, pipeline: req.params.id });
  if (!stage) throw new ApiError(404, 'Pipeline stage not found');
  const { name, probability, color } = req.body || {};
  if (name !== undefined) {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 40) throw new ApiError(400, 'Stage name is required and must be 40 characters or fewer');
    if (await PipelineStage.exists({ pipeline: stage.pipeline, name: name.trim(), _id: { $ne: stage._id } })) throw new ApiError(409, 'A stage with this name already exists in the pipeline');
    stage.name = name.trim();
  }
  if (probability !== undefined) {
    if (!Number.isFinite(Number(probability)) || Number(probability) < 0 || Number(probability) > 100) throw new ApiError(400, 'Stage probability must be between 0 and 100');
    stage.probability = Number(probability);
  }
  if (color !== undefined) {
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw new ApiError(400, 'Stage color must be a six-digit hex color');
    stage.color = color;
  }
  await stage.save();
  res.json({ stage });
});

exports.createStage = asyncHandler(async (req, res) => {
  assertId(req.params.id, 'pipeline id');
  const pipeline = await Pipeline.findById(req.params.id);
  if (!pipeline) throw new ApiError(404, 'Pipeline not found');
  const { name, probability = 20, color = '#7b6ce0', outcome = 'open' } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 40) throw new ApiError(400, 'Stage name is required and must be 40 characters or fewer');
  if (await PipelineStage.exists({ pipeline: pipeline._id, name: name.trim() })) throw new ApiError(409, 'A stage with this name already exists in the pipeline');
  if (!Number.isFinite(Number(probability)) || Number(probability) < 0 || Number(probability) > 100) throw new ApiError(400, 'Stage probability must be between 0 and 100');
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new ApiError(400, 'Stage color must be a six-digit hex color');
  if (!['open', 'won', 'lost'].includes(outcome)) throw new ApiError(400, 'Outcome must be open, won, or lost');
  if (outcome === 'won' && await PipelineStage.exists({ pipeline: pipeline._id, outcome: 'won' })) throw new ApiError(409, 'This pipeline already has a Won outcome stage');
  if (outcome === 'lost' && await PipelineStage.exists({ pipeline: pipeline._id, outcome: 'lost' })) throw new ApiError(409, 'This pipeline already has a Lost outcome stage');
  const existing = await PipelineStage.find({ pipeline: pipeline._id }).sort({ position: 1 });
  const outcomeRank = { open: 0, won: 1, lost: 2 };
  const position = existing.filter((stage) => outcomeRank[stage.outcome] <= outcomeRank[outcome]).length;
  const db = await connectDB();
  const stage = await db.transaction(async () => {
    const shifted = existing.filter((item) => item.position >= position);
    for (const item of shifted) { item.position += 1000; await item.save(); }
    for (const item of shifted) { item.position = item.position - 1000 + 1; await item.save(); }
    return PipelineStage.create({ pipeline: pipeline._id, name: name.trim(), position, probability: Number(probability), color, outcome });
  });
  res.status(201).json({ stage });
});
