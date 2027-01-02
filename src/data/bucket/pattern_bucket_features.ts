import {warnOnce} from '../../util/util.ts';
import {evaluatePatternNames, getPossiblePatternNames} from './pattern_names.ts';

import type {PossiblyEvaluated} from '../../style/properties.ts';
import type {FillStyleLayer} from '../../style/style_layer/fill_style_layer.ts';
import type {FillExtrusionStyleLayer} from '../../style/style_layer/fill_extrusion_style_layer.ts';
import type {LineStyleLayer} from '../../style/style_layer/line_style_layer.ts';
import type {
    BucketFeature,
    PopulateParameters
} from '../bucket.ts';

type PatternStyleLayers = LineStyleLayer[] | FillStyleLayer[] | FillExtrusionStyleLayer[];

export function hasPattern(type: string, layers: PatternStyleLayers, options: PopulateParameters): boolean {
    const patterns = options.patternDependencies;
    let hasPattern = false;

    for (const layer of layers) {
        const patternProperty = (layer.paint as PossiblyEvaluated<any, any>).get(`${type}-pattern`);
        if (!patternProperty.isConstant()) {
            hasPattern = true;
        }

        const constantPattern = patternProperty.constantOr(null);
        if (constantPattern) {
            hasPattern = true;
            patterns[constantPattern.to] =  true;
            patterns[constantPattern.from] =  true;
        }
    }

    return hasPattern;
}

export function addPatternDependencies(type: string, layers: PatternStyleLayers, patternFeature: BucketFeature, parameters: { zoom: number }, options: PopulateParameters): BucketFeature {
    const {zoom} = parameters;
    const patterns = options.patternDependencies;
    for (const layer of layers) {
        const patternProperty = (layer.paint  as PossiblyEvaluated<any, any>).get(`${type}-pattern`);

        const expression = patternProperty.value;
        if (expression.kind === 'constant') continue;

        const names = evaluatePatternNames(expression, zoom, patternFeature, {});
        patterns[names.min] = true;
        patterns[names.mid] = true;
        patterns[names.max] = true;
        // save for layout
        patternFeature.patterns[layer.id] = names;

        // A feature without an id cannot be given a state.
        if (!expression.isStateDependent || patternFeature.id === undefined) continue;

        const possible = getPossiblePatternNames(expression, zoom, patternFeature);
        if (!possible.isComplete) {
            warnOnce(`Layer "${layer.id}": ${type}-pattern computes an image name from "feature-state". Only images that are written out in the expression, for example as the outputs of a "match", are available to every state.`);
        }
        patternFeature.patterns[layer.id].possible = [...possible.names];
        for (const name of possible.names) {
            patterns[name] = true;
        }
    }
    return patternFeature;
}
