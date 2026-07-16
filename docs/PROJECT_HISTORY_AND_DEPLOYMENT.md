# BeeSafe — Queen Detection: Project History & Deployment Spec

> **Author:** Mohamed Amine Barhoumi  
> **Date:** July 2026  
> **Model shipped:** `bee_clean_yolo11s` — YOLOv11s @ 1280 (honest 3-class), exported INT8 TFLite @ 768 for Android

---

## Table of Contents

1. [Project Arc in One Line](#1-project-arc-in-one-line)
2. [Phase-by-Phase History](#2-phase-by-phase-history)
   - [Phase 1 — Assembling Data](#phase-1--assembling-data)
   - [Phase 2 — First Models Plateaued](#phase-2--first-models-plateaued)
   - [Phase 3 — Deploy Evaluation](#phase-3--deploy-evaluation)
   - [Phase 4 — First Pivot: Label Problem, Not Data Problem](#phase-4--first-pivot-label-problem-not-data-problem)
   - [Phase 5 — Cleaning Labels → The Breakthrough](#phase-5--cleaning-labels--the-breakthrough)
   - [Phase 6 — Second Pivot: Leaky Split](#phase-6--second-pivot-leaky-split)
   - [Phase 7 — The Honest Model](#phase-7--the-honest-model)
   - [Phase 8 — Deployment Analysis](#phase-8--deployment-analysis)
   - [Phase 9 — Presentable 2-Class (Current)](#phase-9--presentable-2-class-current)
3. [Tools Built](#3-tools-built)
4. [Deployment Spec](#4-deployment-spec)
5. [Key Lessons](#5-key-lessons)

---

## 1. Project Arc in One Line

You thought you needed more data — but the two things that actually moved the needle were **(1) fixing loose queen labels** and **(2) discovering your test set was leaking**. Once both were honest, a deployable YOLOv11s hit **~0.90 precision / ~0.87 recall** on queen.

---

## 2. Phase-by-Phase History

### Phase 1 — Assembling Data

**Starting point:** BeeSafe handoff — a single-class queen detector with known issues: loose bounding boxes and weak recall.

**Goal:** Build a "field-reliable dataset."

**Key decisions made:**
- An unlabeled bee set cannot train a detector but works well as **negatives** (no queen present → background frames).
- Brought in two Roboflow sources:
  - **`bees` (varroa-focused):** only 181 queen instances → used as **negative source**.
  - **`Bee Queen Scaner`:** 6,532 queen instances → used as **main positives**, but almost no negatives of its own.
- Merged into a **single-class queen dataset** with capped negatives.

---

### Phase 2 — First Models Plateaued

**Training run:** `yolo11s @ 768`

| Metric | Value |
|---|---|
| mAP50 | 0.73 |
| Recall | 0.68 |
| Localization | 0.43 |

**Hypothesis at the time:** Data-limited — retrained with a fixed `close_mosaic` schedule. No improvement. Two runs landing in the same place pointed toward needing more footage.

**What we missed:** The plateau wasn't a data quantity problem at all (see Phase 4).

---

### Phase 3 — Deploy Evaluation

Built `eval_queen.py` for frame-level evaluation at deploy thresholds.

**Surprising finding:** False positives were already solved — **0/320 background frames** triggered a queen detection. The real weakness was **recall / misses**.

**Path C (second-stage verifier) — considered and correctly rejected:**  
A second-stage classifier has nothing to filter (FP problem doesn't exist) and cannot recover misses by design. Rejected.

---

### Phase 4 — First Pivot: Label Problem, Not Data Problem

`miss_analysis.py` revealed the missed queens were **large boxes (median 12% of frame)**, not small/occluded ones. That was the tell.

**What the screenshot revealed:** The "misses" were **loose whole-cluster mislabels** — boxes drawn over an entire bee cluster and labeled "queen." The model wasn't missing queens; it was correctly refusing to fire on vague cluster boxes.

**`audit_labels.py` confirmed:** Scanner had **mixed annotation quality**:
- ✅ Pristine tight masks (median 0.3% of frame area)
- ❌ Loose boxes holding entire clusters, mislabeled as queen

**Root cause identified:** The label noise was the ceiling on mAP50 and recall. More data would have just added more of the same bad labels.

---

### Phase 5 — Cleaning Labels → The Breakthrough

**Fix applied in merge pipeline:**
- Convert segmentation masks → tight bounding boxes
- Drop oversized box-mislabels (threshold on relative box area)

**Retrain result — same architecture, clean labels:**

| Metric | Before (dirty) | After (clean) |
|---|---|---|
| mAP50 | 0.73 | **0.877** |
| Recall | 0.68 | **0.816** |
| Localization | 0.43 | **0.556** |
| Frame recall | — | **91.9%** |

Every gate target cleared. The loose labels had been the ceiling all along.

---

### Phase 6 — Second Pivot: Leaky Split

**New evidence:** You uploaded `best-esiea.pt` (a model that "tested better") and its prepare notebook.

**Metadata extraction revealed:**
- Architecture: `yolo11x @ 1280`
- Classes: 3 (`bee / queen / drone`)
- Dataset: `dataset_clean` built with a **leakage-free, video-grouped split**

**What this exposed:** Our `queen_merged` split leaked near-duplicate video frames across train/test. The 91.9% frame recall was **inflated** — the model had effectively seen the test frames during training.

**Reframe:** We needed honest numbers on a clean, non-leaking split before this model could be called deployable.

---

### Phase 7 — The Honest Model

**Ported to:**
- `prepare_dataset_clean.py` — leakage-free, video-grouped split + seg→box integrated
- `train_bee_yolo11s.py` — 3-class training

**Training run:** `yolo11s @ 1280`, 3-class (`bee / queen / drone`)

> Training was interrupted at epoch 57, resumed to 88. Model overfit after ~epoch 55; `best.pt` captured the peak.

**Honest results at `conf=0.40`:**

| Class | Metric | Value |
|---|---|---|
| Queen | mAP50 | **0.837** |
| Queen | Precision | **0.895** |
| Queen | Recall | **0.866** |
| Queen | F1 | **0.881** |
| Queen↔Drone | Confusion | near-zero |

**This is the real, trustworthy, deployable model: `bee_clean_yolo11s`.**

---

### Phase 8 — Deployment Analysis

**Target device:** HOTWAV R9 Pro tablet — Unisoc T606 SoC (weak, no GPU acceleration for ML).

**`deploy_benchmark.py` — accuracy vs. resolution mapping:**

| Resolution | Assessment |
|---|---|
| 640 | Too lossy, not recommended |
| **768** | **Live sweet spot — chosen for real-time** |
| 1280 | Best accuracy but too heavy for T606 real-time |

**Threshold decisions (`best_thresholds.py`):**
- F1-optimal queen threshold: **0.55**
- ≥90% precision threshold: **0.40**
- **Live deployment: use 0.40** (precision bias for field use)

**`confusion_per_class_thresh.py`:** Produced per-class confusion matrix at deployed thresholds.

**`export_models.py` targets:**

| Target | Format | Resolution | Notes |
|---|---|---|---|
| HOTWAV R9 Pro (Android) | TFLite INT8 | 768 | CPU/XNNPACK, frame-skip + k-of-N temporal vote |
| iPhone 12 (iOS) | CoreML FP16 | 1280 | A14 Bionic strong enough for full res |

**Runtime strategy for Android (T606):**
- INT8 quantization
- XNNPACK delegate
- Frame-skip (process every Nth frame)
- k-of-N temporal vote (queen confirmed only if detected in k of the last N frames)

---

### Phase 9 — Presentable 2-Class (Current)

**Problem:** The 3-class model has a **4% recall on the `bee` class**, which is not presentable. A broken class undermines confidence in the whole model.

**Solution — `make_2class.py`:**
- Relabel `dataset_clean`: keep `queen` and `drone`, remap `worker bee` annotations as **background** (not a class)
- Workers are kept as background — not dropped — to preserve queen's false-positive suppression (the model still learns "this is not a queen")

**Next step:** Train 2-class, compare head-to-head against the 3-class on the same honest test split.

---

## 3. Tools Built

| Script | Purpose |
|---|---|
| `prepare_dataset_clean.py` | Leakage-free video-grouped split + seg→box integration |
| `merge` pipeline | Merge Roboflow sources, cap negatives, convert masks→tight boxes, drop mislabels |
| `train_bee_yolo11s.py` | Model training (3-class, configurable arch/res) |
| `eval_queen.py` | Frame-level evaluation at deploy thresholds |
| `deploy_benchmark.py` | Accuracy vs. resolution sweep for target device |
| `best_thresholds.py` | F1-optimal and precision-gated threshold search |
| `confusion_per_class_thresh.py` | Per-class confusion matrix at deployed thresholds |
| `miss_analysis.py` | Characterize missed detections (size, position, class) |
| `audit_labels.py` | Detect loose/cluster mislabels in annotation sets |
| `export_models.py` | Export TFLite INT8 (Android) + CoreML (iOS) |
| `make_2class.py` | Relabel dataset_clean to queen+drone, workers→background |

---

## 4. Deployment Spec

### Shipped Model
- **File:** `bee_clean_yolo11s` (`best.pt`, peak at ~epoch 55)
- **Architecture:** YOLOv11s
- **Training resolution:** 1280
- **Classes:** 3 (bee / queen / drone) — *2-class variant pending*

### Android (HOTWAV R9 Pro, Unisoc T606)
- **Export:** TFLite INT8
- **Inference resolution:** 768
- **Delegate:** CPU + XNNPACK
- **Queen confidence threshold:** 0.40
- **Runtime:** Frame-skip + k-of-N temporal vote
- **Target latency:** Live video (≤200ms/frame target)

### iOS (iPhone 12, A14 Bionic)
- **Export:** CoreML FP16
- **Inference resolution:** 1280
- **Queen confidence threshold:** 0.40

### Performance (honest, leakage-free test split)

| Metric | Value |
|---|---|
| Queen mAP50 | 0.837 |
| Queen Precision @ 0.40 | 0.895 |
| Queen Recall @ 0.40 | 0.866 |
| Queen F1 @ 0.40 | 0.881 |
| Queen↔Drone confusion | near-zero |

---

## 5. Key Lessons

1. **Label quality > data quantity.** Both major accuracy jumps came from fixing annotations, not adding more images. Audit your labels before scaling your dataset.

2. **Always check your split for leakage.** Video-sourced datasets almost always have near-duplicate frames. Group by video/sequence before splitting, or your test metrics are fiction.

3. **Diagnose before you treat.** `miss_analysis.py` and `audit_labels.py` cost a day of work and saved weeks of pointless training runs. When a model plateaus, investigate the data first.

4. **A second-stage verifier can't fix recall.** It filters false positives. If your problem is misses, a downstream filter makes nothing better and can only make it worse.

5. **Match deployment target early.** The T606 constraint (weak SoC, no GPU) forced INT8 + frame-skip — decisions that should inform training resolution choices from the start.

---

*Document generated from conversation history. Last updated: July 2026.*
