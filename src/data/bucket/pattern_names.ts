import {CompoundExpression, EvaluationContext, expressions} from '@maplibre/maplibre-gl-style-spec';

import type {CompositeExpression, Expression, Feature, FeatureState, SourceExpression, ZoomConstantExpression} from '@maplibre/maplibre-gl-style-spec';

/**
 * The names of the images a pattern cross-fades between: at the integer zoom below the zoom of the tile, at the zoom of
 * the tile, and at the integer zoom above it.
 */
export type PatternNames = {
    min: string;
    mid: string;
    max: string;
};

/** The names of the images a pattern can switch to when the state of its feature changes. */
type PossiblePatternNames = {
    names: Set<string>;
    /** Whether `names` holds every image the pattern can switch to. */
    isComplete: boolean;
};

/**
 * For each kind of expression that passes on the value of one of its sub-expressions unchanged, how to get the
 * sub-expressions that a state can lead to. An expression that computes a new value, such as `concat`, has no entry.
 *
 * The parser also adds the last two on its own, around a value whose type it does not know.
 */
const POSSIBLE_OUTPUTS = new Map<unknown, (expression: any, context: EvaluationContext) => Expression[]>([
    [expressions.match, getMatchOutputs],
    [expressions.case, getCaseOutputs],
    [expressions.step, getStepOutputs],
    [expressions.coalesce, ({args}) => args],
    [expressions.let, ({result}) => [result]],
    [expressions.var, ({boundExpression}) => [boundExpression]],
    [expressions.image, ({input}) => [input]],
    [expressions.string, ({args}) => args],
    [expressions['to-string'], ({args}) => args]
]);

/** Whether an expression reads the state, kept because it is asked again for every feature of a tile. */
const stateDependence = new WeakMap<Expression, boolean>();

/** Evaluates the pattern of a feature in a given state, for a tile at `zoom`. */
export function evaluatePatternNames(expression: SourceExpression | CompositeExpression, zoom: number, feature: Feature, featureState: FeatureState): PatternNames {
    const evaluate = (atZoom: number): string => {
        const image = expression.evaluate({zoom: atZoom}, feature, featureState);
        return image?.name ? image.name : image;
    };
    return {min: evaluate(zoom - 1), mid: evaluate(zoom), max: evaluate(zoom + 1)};
}

/**
 * Lists the images that the pattern of a feature can switch to through its `feature-state`.
 *
 * The worker fills the image atlas of a tile without knowing the state of any feature, so the atlas has to hold every
 * image that a state can pick. A part of the expression that does not read the state is evaluated, because its value is
 * fixed for the feature. Where the state decides between branches, all of them are possible.
 */
export function getPossiblePatternNames(expression: SourceExpression | CompositeExpression, zoom: number, feature: Feature): PossiblePatternNames {
    const names = new Set<string>();
    const context = new EvaluationContext();
    context.feature = feature;
    context.featureState = {};

    let isComplete = true;
    for (const atZoom of [zoom - 1, zoom, zoom + 1]) {
        context.globals = {zoom: atZoom, globalState: expression._globalState};
        isComplete = addPossibleNames((expression as ZoomConstantExpression<'source'>)._styleExpression.expression, context, names) && isComplete;
    }
    return {names, isComplete};
}

/**
 * Adds the images an expression can evaluate to, and returns whether they could all be listed. An expression that fails
 * to evaluate for this feature does not name an image.
 */
function addPossibleNames(expression: Expression, context: EvaluationContext, names: Set<string>): boolean {
    try {
        if (!isStateDependent(expression)) {
            const image = expression.evaluate(context);
            if (image) names.add(image.toString());
            return true;
        }

        const getOutputs = POSSIBLE_OUTPUTS.get(expression.constructor);
        if (!getOutputs) return false;

        let isComplete = true;
        for (const output of getOutputs(expression, context)) {
            isComplete = addPossibleNames(output, context, names) && isComplete;
        }
        return isComplete;
    } catch {
        return true;
    }
}

function getMatchOutputs({input, inputType, cases, outputs, otherwise}: any, context: EvaluationContext): Expression[] {
    if (isStateDependent(input)) return [...outputs, otherwise];

    const value = input.evaluate(context);
    return [typeof value === inputType.kind && outputs[cases[value]] || otherwise];
}

function getCaseOutputs({branches, otherwise}: any, context: EvaluationContext): Expression[] {
    const possible: Expression[] = [];
    for (const [test, output] of branches) {
        if (isStateDependent(test)) {
            possible.push(output);
        } else if (test.evaluate(context)) {
            return [...possible, output];
        }
    }
    return [...possible, otherwise];
}

function getStepOutputs({input, labels, outputs}: any, context: EvaluationContext): Expression[] {
    if (isStateDependent(input)) return outputs;

    const value = input.evaluate(context);
    const passedLabels = labels.filter((label) => label <= value);
    return [outputs[Math.max(passedLabels.length - 1, 0)]];
}

function isStateDependent(expression: Expression): boolean {
    if (stateDependence.has(expression)) return stateDependence.get(expression);

    let dependent = expression instanceof CompoundExpression && expression.name === 'feature-state';
    forEachInput(expression, (input) => {
        dependent ||= isStateDependent(input);
    });
    stateDependence.set(expression, dependent);
    return dependent;
}

/** Visits the sub-expressions of an expression. A `var` has none of its own, so its bound expression is visited. */
function forEachInput(expression: Expression, visit: (input: Expression) => void): void {
    if (expression.constructor === expressions.var) {
        visit((expression as any).boundExpression);
        return;
    }
    expression.eachChild(visit);
}
