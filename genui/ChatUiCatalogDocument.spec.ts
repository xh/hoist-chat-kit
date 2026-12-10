import {render, screen, waitFor} from '@testing-library/react';
import {fragment} from '@xh/hoist/cmp/layout';
import type {PlainObject} from '@xh/hoist/core';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {isEmpty, isString} from 'lodash';
import type {ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
    ChatModel,
    type ChatDataPart,
    type ChatMessage,
    type ChatPartRenderContext,
    type ChatSourcePart,
    type ChatToolCallPart
} from '../core';
import {ScriptedChatTransport, dataEvents, toolCallEvents, textEvents} from '../transport';
import {ChatArtifactRegistry} from './ChatArtifactRegistry';
import {type ChatDataLoadModel, useChatDataLoad} from './ChatDataLoadModel';
import {type ChatUiAnswerRenderer, ChatUiCatalog, type ChatUiCatalogConfig} from './ChatUiCatalog';
import type {
    ChatUiComponentSpec,
    ChatUiDocumentContext,
    ChatUiFallbackSpec
} from './ChatUiComponentSpec';
import {type ChatUiDocument, toChatUiDocument} from './ChatUiDocument';
import {validateSchema} from '../impl/SchemaUtils';

/**
 * Every generative UI answer is a flat document of elements keyed by id. Apps rely on the catalog
 * to report each structural and props problem in a form the model can fix, to repair only what
 * loses nothing, to render a streaming document as far as it has arrived, and to contain each
 * broken element in a fallback so the rest of the answer still shows.
 */
describe('ChatUiCatalog documents', () => {
    beforeAll(() => initTestAppAsync());

    describe('validateDocument', () => {
        it('accepts a nested document with children and slots', () => {
            expect(createCatalog().validateDocument(NESTED)).toEqual([]);
        });

        it.each<[string, PlainObject, string[]]>([
            ['a document that is not an object', [] as any, ['expected object, got array']],
            ['a missing root', {elements: {}}, ['root: required']],
            ['missing elements', {root: 'a'}, ['elements: required']],
            [
                'a root that names no element',
                {root: 'a', elements: {}},
                ["root: unknown element 'a'"]
            ],
            [
                'a child id that names no element',
                doc({top: stack(['n1', 'gone']), n1: noteEl('a')}),
                ["elements.top.children[1]: unknown element 'gone'"]
            ],
            [
                'a cycle',
                doc({top: stack(['a']), a: stack(['b']), b: stack(['a'])}),
                ["elements.b.children[0]: 'a' is already a child of 'top'"]
            ],
            [
                'a cycle away from the root',
                doc({top: stack([]), a: stack(['b']), b: stack(['a'])}),
                ['elements.a: cycle a > b > a']
            ],
            [
                'the root as a child',
                doc({top: stack(['top'])}),
                ["elements.top.children[0]: 'top' is the root of the document"]
            ],
            [
                'a child under two parents',
                doc({top: stack(['a', 'b']), a: stack(['n']), b: stack(['n']), n: noteEl('x')}),
                ["elements.b.children[0]: 'n' is already a child of 'a'"]
            ],
            [
                'children on a component that takes none',
                doc({top: {...noteEl('x'), children: ['n']}, n: noteEl('y')}),
                ["elements.top.children: component 'note' takes no children"]
            ],
            [
                'an unknown slot',
                doc({top: {...stack([]), slots: {footer: []}}}),
                ["elements.top.slots.footer: component 'stack' has no slot 'footer'"]
            ],
            [
                'a child id that is not a string',
                doc({top: stack([7 as any])}),
                ['elements.top.children[0]: expected string, got number']
            ],
            [
                'an unknown component',
                doc({top: {component: 'chart', props: {}}}),
                ["elements.top.component: unknown component 'chart'"]
            ],
            [
                'an element that is not an object',
                doc({top: 'note' as any}),
                ['elements.top: expected object, got string']
            ],
            [
                'invalid props, with their paths',
                doc({top: stack(['n']), n: {component: 'note', props: {text: 7}}}),
                ['elements.n.props.text: expected string, got number']
            ],
            [
                'a failed validate function, under the element path',
                doc({top: noteEl('bad')}),
                ['elements.top.props.text: must not be "bad"']
            ]
        ])('reports %s', (_, document, errors) => {
            expect(createCatalog().validateDocument(document as ChatUiDocument)).toEqual(errors);
        });

        it('names an element with an odd id in brackets', () => {
            expect(
                createCatalog().validateDocument(
                    doc({top: stack(['my note']), 'my note': {component: 'note', props: {text: 1}}})
                )
            ).toEqual(['elements["my note"].props.text: expected string, got number']);
        });

        it('applies the element, depth and inline row caps', () => {
            const catalog = createCatalog({
                limits: {maxElements: 3, maxDepth: 2, maxInlineRows: 2}
            });

            expect(
                catalog.validateDocument(
                    doc({
                        top: stack(['a', 'b', 'c']),
                        a: noteEl('a'),
                        b: noteEl('b'),
                        c: noteEl('c')
                    })
                )
            ).toEqual(['elements: expected at most 3 elements, got 4']);
            expect(
                catalog.validateDocument(doc({top: stack(['a']), a: stack(['b']), b: noteEl('b')}))
            ).toEqual(['elements.b: more than 2 levels deep']);
            expect(
                catalog.validateDocument(
                    doc({top: {component: 'list', props: {items: ['a', 'b', 'c']}}})
                )
            ).toEqual([
                'elements.top.props.items: expected at most 2 items inline, got 3 - pass large data by reference'
            ]);
        });

        it('accepts a partial document that could still become valid', () => {
            const catalog = createCatalog(),
                partial = {
                    root: 'top',
                    elements: {
                        top: stack(['n1', 'n2']),
                        n1: {component: 'no'},
                        n2: {component: 'note', props: {}}
                    }
                };

            expect(catalog.validateDocument(partial as any, {isPartial: true})).toEqual([]);
            expect(catalog.validateDocument({} as any, {isPartial: true})).toEqual([]);
            expect(catalog.validateDocument(partial as any)).toEqual([
                "elements.n1.component: unknown component 'no'"
            ]);
        });

        it('waits for the last child id of the last element, which may be cut short', () => {
            const catalog = createCatalog(),
                cut = doc({top: stack(['n1']), n1: noteEl('a'), n12: stack(['n1'])});

            expect(catalog.validateDocument(cut, {isPartial: true})).toEqual([]);
            expect(catalog.validateDocument(cut)).toEqual([
                "elements.n12.children[0]: 'n1' is already a child of 'top'"
            ]);
        });

        it('still reports what no further streaming could fix', () => {
            const catalog = createCatalog();
            expect(
                catalog.validateDocument(doc({top: stack(['top', 'a'])}), {isPartial: true})
            ).toEqual(["elements.top.children[0]: 'top' is the root of the document"]);
            expect(
                catalog.validateDocument(doc({top: {component: 'zzz'}} as any), {isPartial: true})
            ).toEqual(["elements.top.component: unknown component 'zzz'"]);
        });
    });

    describe('repairDocument', () => {
        it('drops unknown keys, at the top and on elements', () => {
            const input = {
                root: 'top',
                catalogVersion: 'v1',
                version: 2,
                elements: {top: {...noteEl('a'), id: 'top', visible: true}}
            } as any;
            expect(createCatalog().repairDocument(input)).toEqual({
                root: 'top',
                catalogVersion: 'v1',
                elements: {top: noteEl('a')}
            });
        });

        it('takes a list of elements with unique ids as a map', () => {
            const input = {
                root: 'a',
                elements: [
                    {id: 'a', ...stack(['b'])},
                    {id: 'b', ...noteEl('x')}
                ]
            };
            expect(createCatalog().repairDocument(input as any)).toEqual(
                doc({a: stack(['b']), b: noteEl('x')}, 'a')
            );
        });

        it('leaves a list of elements with duplicate ids for the checks to report', () => {
            const input = {
                    root: 'a',
                    elements: [
                        {id: 'a', ...noteEl('x')},
                        {id: 'a', ...noteEl('y')}
                    ]
                },
                catalog = createCatalog();
            expect(catalog.validateDocument(catalog.repairDocument(input as any))).toEqual([
                'elements: expected object, got array'
            ]);
        });

        it('takes type as the component, adds empty props, and wraps a single child id', () => {
            const input = {
                root: 'top',
                elements: {top: {type: 'stack', children: 'n'}, n: noteEl('x')}
            };
            expect(createCatalog().repairDocument(input as any)).toEqual(
                doc({top: stack(['n']), n: noteEl('x')})
            );
        });

        it('moves declared props written beside props into props, without overwriting', () => {
            const input = {root: 'n', elements: {n: {component: 'note', text: 'moved', props: {}}}},
                kept = {
                    root: 'n',
                    elements: {n: {component: 'note', text: 'lost', props: {text: 'kept'}}}
                },
                catalog = createCatalog();

            expect(catalog.repairDocument(input as any).elements.n.props).toEqual({text: 'moved'});
            expect(catalog.repairDocument(kept as any).elements.n.props).toEqual({text: 'kept'});
        });

        it('leaves its input as it was', () => {
            const input = {
                    root: 'top',
                    extra: 1,
                    elements: {top: {type: 'note', props: {text: 'a'}}}
                },
                copy = structuredClone(input);
            createCatalog().repairDocument(input as any);
            expect(input).toEqual(copy);
        });

        it('keeps isPartial on an element through repairDocument', () => {
            const repaired = createCatalog().repairDocument({
                root: 'a',
                elements: {a: {component: 'list', props: {}, isPartial: true}}
            });

            expect(repaired.elements.a.isPartial).toBe(true);
        });
    });

    describe('migrateDocument', () => {
        it('upgrades a document from an older version, through each migration in turn', () => {
            const catalog = createCatalog({
                    migrations: {
                        v1: d => ({
                            ...d,
                            catalogVersion: 'v2',
                            elements: renameNotes(d, 'v1', 'v2')
                        }),
                        v2: d => ({
                            ...d,
                            catalogVersion: null,
                            elements: renameNotes(d, 'v2', 'now')
                        })
                    }
                }),
                old = {...doc({top: noteEl('v1')}), catalogVersion: 'v1'};

            expect(catalog.migrateDocument(old).elements.top.props.text).toBe('now');
        });

        it("renders a document with no version of its own through its message's version", () => {
            const catalog = createCatalog({
                    migrations: {
                        v1: d => ({
                            ...d,
                            catalogVersion: null,
                            elements: renameNotes(d, 'v1', 'now')
                        })
                    }
                }),
                context = {
                    ...documentContext(),
                    chatModel: {
                        getMessage: () => ({metadata: {catalogVersion: 'v1'}})
                    } as unknown as ChatModel
                };

            expect(markup(catalog.renderDocument(doc({top: noteEl('v1')}), context))).toBe('(now)');
        });

        it("renders a stored tag for a renamed component through the catalog's migrations", () => {
            const catalog = createCatalog({
                    migrations: {
                        v1: d => ({
                            ...d,
                            catalogVersion: null,
                            elements: {root: {...d.elements.root, component: 'note'}}
                        })
                    }
                }),
                [segment] = catalog.parseTags('<ui-memo text="hi"/>'),
                context = {
                    ...documentContext(),
                    chatModel: {
                        getMessage: () => ({metadata: {catalogVersion: 'v1'}})
                    } as unknown as ChatModel
                };

            expect(markup(catalog.renderSegment(segment, context))).toBe('(hi)');
        });

        it('leaves a current document, or one with no migration, as it is', () => {
            const migrate = vi.fn(),
                catalog = createCatalog({migrations: {v1: migrate}}),
                current = {...doc({top: noteEl('a')}), catalogVersion: catalog.version},
                unknown = {...doc({top: noteEl('a')}), catalogVersion: 'v0'};

            expect(catalog.migrateDocument(current)).toBe(current);
            expect(catalog.migrateDocument(unknown)).toBe(unknown);
            expect(migrate).not.toHaveBeenCalled();
        });
    });

    describe('renderDocument', () => {
        it('renders elements with their children and named slots', () => {
            expect(markup(createCatalog().renderDocument(NESTED, documentContext()))).toBe(
                '[(Head)(a)(b)]'
            );
        });

        it('renders a placeholder for a child that has not arrived', () => {
            const partial = {root: 'top', elements: {top: stack(['n1', 'n2']), n1: noteEl('a')}},
                html = markup(
                    createCatalog().renderDocument(partial, documentContext({isPartial: true}))
                );

            expect(html).toContain('(a)');
            expect(html).toContain('Building…');
        });

        it('reads a child id such as constructor as a missing element, not an inherited member', () => {
            const partial = {
                    root: 'top',
                    elements: {top: stack(['n1', 'constructor', 'toString']), n1: noteEl('a')}
                },
                html = markup(
                    createCatalog().renderDocument(partial, documentContext({isPartial: true}))
                );

            expect(html).toContain('(a)');
            expect(html.match(/Building…/g)).toHaveLength(2);
        });

        it('renders a placeholder while the root or a component name streams', () => {
            const catalog = createCatalog(),
                context = documentContext({isPartial: true});

            expect(markup(catalog.renderDocument({} as any, context))).toContain('Building…');
            expect(
                markup(
                    catalog.renderDocument(
                        {root: 'n', elements: {n: {component: 'no'}}} as any,
                        context
                    )
                )
            ).toContain('Building…');
        });

        it('renders a fallback for an element with a problem, and the rest of the document', () => {
            const warn = silenceWarnings(),
                broken = doc({
                    top: stack(['ok', 'bad', 'gone']),
                    ok: noteEl('fine'),
                    bad: {component: 'note', props: {text: 1}}
                }),
                html = markup(createCatalog().renderDocument(broken, documentContext()));

            expect(html).toContain('(fine)');
            expect(html).toContain('This note could not be displayed.');
            expect(html).toContain('elements.bad.props.text: expected string, got number');
            expect(html).toContain('elements.gone: missing');
            expect(warn).toHaveBeenCalledTimes(2);
        });

        it('renders an element with an elementErrors entry as a fallback, and its siblings', () => {
            silenceWarnings();
            const html = markup(
                createCatalog().renderDocument(NESTED, {
                    ...documentContext(),
                    elementErrors: {b: ['elements.b: written wrong'], gone: ['ignored']}
                })
            );

            expect(html).toContain('(Head)');
            expect(html).toContain('(a)');
            expect(html).not.toContain('(b)');
            expect(html).toContain('This note could not be displayed.');
            expect(html).toContain('elements.b: written wrong');
        });

        it('renders one fallback for a document whose structure is broken', () => {
            silenceWarnings();
            const html = markup(
                createCatalog().renderDocument(
                    doc({top: stack(['a']), a: stack(['top'])}),
                    documentContext()
                )
            );
            expect(html).toContain('This content could not be displayed.');
            expect(html).not.toContain('Building');
        });

        it('repairs the document before it renders', () => {
            const input = {root: 'n', elements: {n: {type: 'note', text: 'repaired'}}};
            expect(markup(createCatalog().renderDocument(input as any, documentContext()))).toBe(
                '(repaired)'
            );
        });

        it('contains an element that throws in a fallback, and renders the rest', () => {
            silenceWarnings();
            const error = vi.spyOn(console, 'error').mockImplementation(() => {});
            onTestFinished(() => error.mockRestore());

            const boom: ChatUiComponentSpec = {
                    name: 'boom',
                    description: 'Throws.',
                    props: {type: 'object'},
                    render: () => {
                        throw new Error('Kaboom');
                    }
                },
                catalog = createCatalog({components: [STACK, NOTE, boom]});

            const {container} = render(
                fragment(
                    catalog.renderDocument(
                        doc({
                            top: stack(['b', 'n']),
                            b: {component: 'boom', props: {}},
                            n: noteEl('alive')
                        }),
                        documentContext()
                    )
                )
            );

            expect(container.textContent).toContain('(alive)');
            expect(screen.getByText('This boom could not be displayed.')).toBeTruthy();
            expect(screen.getByText('Kaboom')).toBeTruthy();
        });

        it('gives an element that threw while partial another try once complete', () => {
            silenceWarnings();
            const error = vi.spyOn(console, 'error').mockImplementation(() => {});
            onTestFinished(() => error.mockRestore());

            const fragile: ChatUiComponentSpec = {
                    name: 'fragile',
                    description: 'Throws on partial props.',
                    props: {type: 'object'},
                    render: (_, {isPartial}) => {
                        if (isPartial) throw new Error('Not yet');
                        return 'whole';
                    }
                },
                catalog = createCatalog({components: [fragile]}),
                fragileDoc = doc({top: {component: 'fragile', props: {}}}),
                {container, rerender} = render(
                    fragment(catalog.renderDocument(fragileDoc, documentContext({isPartial: true})))
                );
            expect(container.textContent).toContain('Not yet');

            rerender(fragment(catalog.renderDocument(fragileDoc, documentContext())));
            expect(container.textContent).toBe('whole');
        });

        it('uses the configured fallback and placeholder', () => {
            silenceWarnings();
            const catalog = createCatalog({
                fallback: ({component, errors}) => `!${component}:${errors.length}`,
                placeholder: ({displayName}) => `…${displayName}`
            });

            expect(
                markup(
                    catalog.renderDocument(
                        doc({top: {component: 'note', props: {text: 1}}}),
                        documentContext()
                    )
                )
            ).toBe('!note:1');
            expect(
                markup(
                    catalog.renderDocument(
                        {root: 'top', elements: {}},
                        documentContext({isPartial: true})
                    )
                )
            ).toBe('…null');
        });

        describe('sources that elements list', () => {
            const SOURCES: ChatUiComponentSpec<{items: string[]}> = {
                    name: 'sources',
                    description: 'A list of sources.',
                    props: {
                        type: 'object',
                        required: ['items'],
                        properties: {items: {type: 'array', items: {type: 'string'}}}
                    },
                    validate: ({items}) => (items.includes('bad') ? ['items: bad'] : []),
                    render: () => null,
                    sources: ({items}) => items.map(it => ({type: 'source', id: it, title: it}))
                },
                PROBE: ChatUiComponentSpec = {
                    name: 'probe',
                    description: 'Shows the sources it can cite.',
                    props: {type: 'object', properties: {}},
                    render: (_, {sources}) => `<${sources?.map(it => it.id).join(',') ?? 'none'}>`
                },
                sourcesEl = (items: string[], isPartial?: boolean) => ({
                    component: 'sources',
                    props: {items},
                    ...(isPartial != null ? {isPartial} : {})
                }),
                render = (elements: Record<string, PlainObject>, isPartial = false) =>
                    markup(
                        createCatalog({components: [STACK, SOURCES, PROBE]}).renderDocument(
                            doc(elements),
                            documentContext({isPartial})
                        )
                    );

            it('gives each element the sources of its whole document, from a list after it too', () => {
                // The inner stack renders its own brackets, around lists that show nothing.
                expect(
                    render({
                        top: stack(['p', 'inner', 'a']),
                        p: {component: 'probe', props: {}},
                        inner: {...stack(['b']), slots: {header: ['h']}},
                        h: sourcesEl(['h1']),
                        b: sourcesEl(['b1', 'b2']),
                        a: sourcesEl(['a1'])
                    })
                ).toBe('[<h1,b1,b2,a1>[]]');
            });

            it('lists none for a document with no list, or a catalog with no list component', () => {
                expect(render({top: stack(['p']), p: {component: 'probe', props: {}}})).toBe(
                    '[<none>]'
                );
                expect(
                    markup(
                        createCatalog({components: [STACK, PROBE]}).renderDocument(
                            doc({top: stack(['p']), p: {component: 'probe', props: {}}}),
                            documentContext()
                        )
                    )
                ).toBe('[<none>]');
            });

            it('reads a list only once it is complete and valid', () => {
                silenceWarnings();
                const probe = {component: 'probe', props: {}, isPartial: false};
                expect(render({top: stack(['p', 's']), p: probe, s: sourcesEl(['x'])}, true)).toBe(
                    '[<none>]'
                );
                expect(
                    render({top: stack(['p', 's']), p: probe, s: sourcesEl(['x'], false)}, true)
                ).toBe('[<x>]');
                expect(render({top: stack(['p', 's']), p: probe, s: sourcesEl(['bad'])})).toContain(
                    '<none>'
                );
            });

            it('skips a list whose sources throw, and logs it', () => {
                const warn = silenceWarnings(),
                    catalog = createCatalog({
                        components: [
                            STACK,
                            PROBE,
                            {
                                ...SOURCES,
                                sources: () => {
                                    throw new Error('Boom');
                                }
                            }
                        ]
                    });
                expect(
                    markup(
                        catalog.renderDocument(
                            doc({
                                top: stack(['p', 's']),
                                p: {component: 'probe', props: {}},
                                s: sourcesEl(['x'])
                            }),
                            documentContext()
                        )
                    )
                ).toBe('[<none>]');
                expect(warn).toHaveBeenCalled();
            });

            it('keeps only the objects a list returns', () => {
                const catalog = createCatalog({
                    components: [
                        STACK,
                        PROBE,
                        {
                            ...SOURCES,
                            sources: () => [null, false, {type: 'source', id: 'ok'}] as any
                        }
                    ]
                });
                expect(
                    markup(
                        catalog.renderDocument(
                            doc({
                                top: stack(['p', 's']),
                                p: {component: 'probe', props: {}},
                                s: sourcesEl(['x'])
                            }),
                            documentContext()
                        )
                    )
                ).toBe('[<ok>]');
            });

            it('gives a nested document only its own lists', () => {
                const outer = [{type: 'source', id: 'outer'}] as ChatSourcePart[],
                    catalog = createCatalog({components: [STACK, SOURCES, PROBE]});
                expect(
                    markup(
                        catalog.renderDocument(
                            doc({top: stack(['p']), p: {component: 'probe', props: {}}}),
                            {...documentContext(), sources: outer}
                        )
                    )
                ).toBe('[<none>]');
            });

            it('reads a list with the context of its document', () => {
                const read = vi.fn(() => []),
                    catalog = createCatalog({components: [STACK, {...SOURCES, sources: read}]});
                markup(
                    catalog.renderDocument(
                        doc({top: stack(['s']), s: sourcesEl(['x'])}),
                        documentContext()
                    )
                );
                expect(read).toHaveBeenCalledWith(
                    {items: ['x']},
                    expect.objectContaining({messageId: 'm1', isPartial: false})
                );
            });
        });

        it('tells the fallback to draw compact for a component that asks for it', () => {
            silenceWarnings();
            const fallback = (spec: ChatUiFallbackSpec) => `compact:${spec.compact}`,
                broken = doc({top: {component: 'note', props: {text: 1}}}),
                compactCatalog = createCatalog({
                    components: [STACK, {...NOTE, compactFallback: true}],
                    fallback
                });

            expect(markup(compactCatalog.renderDocument(broken, documentContext()))).toBe(
                'compact:true'
            );
            expect(
                markup(createCatalog({fallback}).renderDocument(broken, documentContext()))
            ).toBe('compact:false');
            expect(
                markup(
                    compactCatalog.renderFallback(
                        {component: 'note', caption: 'x', errors: [], input: null, compact: false},
                        documentContext()
                    )
                )
            ).toBe('compact:false');
        });

        it('passes the element and its rendered children to the component', () => {
            const renderStack = vi.fn(() => 'stack'),
                catalog = createCatalog({components: [{...STACK, render: renderStack}, NOTE]});

            markup(
                catalog.renderDocument(doc({top: stack(['n']), n: noteEl('x')}), documentContext())
            );

            const [props, context] = renderStack.mock.calls[0] as any[];
            expect(props).toEqual({});
            expect(context.element).toEqual({id: 'top', ...stack(['n'])});
            expect(markup(context.children)).toBe('(x)');
            expect(context.catalog).toBe(catalog);
        });

        it('renders an element complete, and validates it, when its own isPartial is false in a partial document', () => {
            silenceWarnings();
            const catalog = createCatalog(),
                html = markup(
                    catalog.renderDocument(
                        doc({
                            top: stack(['a', 'b']),
                            a: {...noteEl('bad'), isPartial: false},
                            b: noteEl('bad')
                        }),
                        documentContext({isPartial: true})
                    )
                );

            expect(html).toContain('elements.a.props.text: must not be &quot;bad&quot;');
            expect(html).toContain('(bad)');
        });

        it('runs the full checks on every element of a complete document, whatever its isPartial says', () => {
            silenceWarnings();
            const catalog = createCatalog({components: [NEEDY]}),
                html = markup(
                    catalog.renderDocument(
                        doc({top: {component: 'needy', props: {}, isPartial: true}}),
                        documentContext()
                    )
                );

            expect(html).toContain('This needy could not be displayed.');
            expect(html).toContain('elements.top.props.title: required');
        });

        it("renders a complete xh.chat.ui data part's bad element as a fallback even when it says isPartial", async () => {
            silenceWarnings();
            const catalog = createCatalog({components: [NEEDY]}),
                chatModel = new ChatModel({
                    transport: new ScriptedChatTransport({
                        responses: [
                            [
                                ...dataEvents(
                                    'xh.chat.ui',
                                    doc({top: {component: 'needy', props: {}, isPartial: true}})
                                ),
                                ...textEvents('Done.')
                            ]
                        ]
                    }),
                    dataRenderers: catalog.createDataRenderers()
                });
            onTestFinished(() => chatModel.destroy());

            await chatModel.sendAsync('Show.');

            const message = chatModel.lastMessage,
                part = message.parts.find(it => it.type === 'data') as ChatDataPart,
                html = markup(
                    chatModel.dataRenderers['xh.chat.ui'](part, {
                        chatModel,
                        messageId: message.id
                    })
                );
            expect(html).toContain('This needy could not be displayed.');
        });

        it('renders an xh.chat.ui data part complete once its reply ends, though the document says isPartial', async () => {
            silenceWarnings();
            const catalog = createCatalog({components: [NEEDY]}),
                chatModel = new ChatModel({
                    transport: new ScriptedChatTransport({
                        responses: [
                            [
                                ...dataEvents('xh.chat.ui', {
                                    ...doc({top: {component: 'needy', props: {}}}),
                                    isPartial: true
                                }),
                                ...textEvents('Stopped.')
                            ]
                        ]
                    }),
                    dataRenderers: catalog.createDataRenderers()
                });
            onTestFinished(() => chatModel.destroy());

            await chatModel.sendAsync('Show.');

            const message = chatModel.lastMessage,
                part = message.parts.find(it => it.type === 'data') as ChatDataPart,
                html = markup(
                    chatModel.dataRenderers['xh.chat.ui'](part, {
                        chatModel,
                        messageId: message.id
                    })
                );
            expect(html).toContain('This needy could not be displayed.');
        });
    });

    describe('document tool', () => {
        it('takes a document over the catalog components as its input schema', () => {
            const {documentTool} = createCatalog();

            expect(documentTool).toMatchObject({name: 'show_ui', display: 'inline'});
            expect(documentTool.description).toContain('- stack (default, header):');
            expect(documentTool.description).toContain('- note: A short note.');
            expect(validateSchema(NESTED, documentTool.parameters)).toEqual([]);
            expect(
                validateSchema(
                    doc({top: {component: 'note', props: {text: 1}}}),
                    documentTool.parameters
                )
            ).not.toEqual([]);
            expect(
                validateSchema(
                    doc({top: {...noteEl('a'), children: ['x']}}),
                    documentTool.parameters
                )
            ).not.toEqual([]);
        });

        it('confirms a valid document to the model, and rejects an invalid one with each problem', async () => {
            const {documentTool} = createCatalog(),
                run = (input: PlainObject) =>
                    Promise.resolve().then(() =>
                        documentTool.execute(input, {
                            chatModel: null,
                            toolCallId: 'c1',
                            signal: null
                        })
                    );

            expect(await run(NESTED)).toBe(
                'Rendered a UI of 4 components for the user: stack, note.'
            );
            await expect(run(doc({top: stack(['gone'])}))).rejects.toThrow(
                "nothing was shown. Fix and retry:\n- elements.top.children[0]: unknown element 'gone'"
            );
        });

        it('renders a streaming document, and nothing for a complete one that fails', () => {
            silenceWarnings();
            const {documentTool} = createCatalog(),
                context = renderContext();

            expect(
                markup(
                    documentTool.renderer(
                        callPart('input-streaming', {root: 'top', elements: {top: stack(['n'])}}),
                        context
                    )
                )
            ).toMatch(/^\[<div[^>]*>Building…<\/div>\]$/);
            expect(
                documentTool.renderer(
                    callPart('output-error', doc({top: stack(['gone'])})),
                    context
                )
            ).toBeNull();
        });

        it('renders a document shown by the model as it streams', async () => {
            const catalog = createCatalog(),
                transport = new ScriptedChatTransport({
                    responses: [
                        toolCallEvents('show_ui', NESTED, {chunkSize: 20}),
                        textEvents('Done.')
                    ],
                    delayMs: 0
                }),
                chatModel = new ChatModel({transport, tools: [catalog.documentTool]});
            onTestFinished(() => chatModel.destroy());

            await chatModel.sendAsync('Summarize.');

            const call = chatModel.lastMessage.toolCalls[0];
            expect(call.state).toBe('output-available');
            expect(
                markup(
                    catalog.documentTool.renderer(call, {
                        chatModel,
                        messageId: chatModel.lastMessage.id
                    })
                )
            ).toBe('[(Head)(a)(b)]');
        });

        it('ignores isLoading that the model wrote on an element', () => {
            const catalog = createCatalog({components: [STACK, LOADING]}),
                input = doc({top: {component: 'loading', props: {}, isLoading: true}}),
                dataPart: ChatDataPart = {
                    type: 'data',
                    id: 'd1',
                    dataType: 'xh.chat.ui',
                    data: {...input, elements: [{id: 'top', ...input.elements.top}]}
                };

            expect(
                markup(
                    catalog.documentTool.renderer(
                        callPart('input-available', input),
                        renderContext()
                    )
                )
            ).toBe('(loading=false)');
            expect(
                markup(catalog.createDataRenderers()['xh.chat.ui'](dataPart, renderContext()))
            ).toBe('(loading=false)');
            // Code that runs queries sets it on the documents it builds.
            expect(markup(catalog.renderDocument(input, documentContext()))).toBe('(loading=true)');
        });

        it('offers display-only tools for a server-run loop', () => {
            const {displayTools} = createCatalog();

            expect(displayTools.map(it => it.name)).toEqual([
                'show_stack',
                'show_note',
                'show_list',
                'show_ui'
            ]);
            displayTools.forEach(it => {
                expect(it.execute).toBeUndefined();
                expect(it).toMatchObject({sendToModel: false, display: 'inline'});
                expect(it.renderer).toBeTypeOf('function');
            });
        });
    });

    describe('reference props', () => {
        // With no IntersectionObserver, a component loads as it mounts.
        beforeEach(() => vi.stubGlobal('IntersectionObserver', undefined));
        afterEach(() => vi.unstubAllGlobals());

        const TABLE: ChatUiComponentSpec<{data: string}> = {
            name: 'table',
            description: 'A table over an artifact.',
            props: {type: 'object', required: ['data'], properties: {data: {type: 'string'}}},
            dataProps: [{name: 'data', consumer: 'fullGrid', maxRows: 100}],
            render: (_, context) => describeLoad(useChatDataLoad(context, 'data'))
        };

        it("loads a reference prop's rows from the catalog's registry", async () => {
            const registry = new ChatArtifactRegistry({
                    artifacts: [
                        {
                            id: 'sales',
                            columns: COLUMNS,
                            rows: [{r: 'A'}, {r: 'B'}, {r: 'C'}],
                            totalRows: 3
                        }
                    ]
                }),
                catalog = createCatalog({components: [TABLE], artifacts: () => registry});
            onTestFinished(() => registry.destroy());

            render(fragment(catalog.renderDocument(tableDoc('sales'), documentContext())));

            await waitFor(() => expect(screen.getByText('ready:A,B,C of 3')).toBeTruthy());
        });

        it("reads the chat's own registry when the catalog has no artifacts config", async () => {
            const catalog = createCatalog({components: [TABLE]}),
                chatModel = new ChatModel({
                    transport: new ScriptedChatTransport(),
                    initialMessages: [
                        {
                            role: 'assistant',
                            parts: [],
                            metadata: {
                                artifacts: [
                                    {id: 'sales', columns: COLUMNS, rows: [{r: 'A'}], totalRows: 1}
                                ]
                            }
                        }
                    ]
                });
            onTestFinished(() => chatModel.destroy());

            render(
                fragment(
                    catalog.renderDocument(tableDoc('sales'), {...documentContext(), chatModel})
                )
            );

            await waitFor(() => expect(screen.getByText('ready:A of 1')).toBeTruthy());
        });

        it('shows a reference to a missing artifact as missing, or waiting while streaming', async () => {
            const catalog = createCatalog({components: [TABLE]}),
                chatModel = {streamingMessageId: 'm1', getMessage: () => null} as any;

            render(fragment(catalog.renderDocument(tableDoc('sales'), documentContext())));
            await waitFor(() => expect(screen.getByText('missing')).toBeTruthy());

            render(
                fragment(
                    catalog.renderDocument(tableDoc('sales'), {
                        ...documentContext(),
                        chatModel,
                        messageId: 'm1'
                    })
                )
            );
            await waitFor(() => expect(screen.getByText('waiting')).toBeTruthy());
        });

        it('takes a data prop that is an id or the rows themselves', async () => {
            const DUAL: ChatUiComponentSpec<{data: string | PlainObject[]}> = {
                    ...TABLE,
                    props: {
                        type: 'object',
                        required: ['data'],
                        properties: {
                            data: {
                                anyOf: [{type: 'string'}, {type: 'array', items: {type: 'object'}}]
                            }
                        }
                    },
                    render: ({data}, context) => {
                        const load = useChatDataLoad(context, 'data');
                        return isString(data)
                            ? describeLoad(load)
                            : `rows:${data.map(it => it.r).join(',')}`;
                    }
                },
                registry = new ChatArtifactRegistry({
                    artifacts: [{id: 'sales', columns: COLUMNS, rows: [{r: 'A'}], totalRows: 1}]
                }),
                catalog = createCatalog({components: [DUAL], artifacts: () => registry}),
                rowsDoc = doc({t: {component: 'table', props: {data: [{r: 'X'}, {r: 'Y'}]}}}, 't');
            onTestFinished(() => registry.destroy());

            render(fragment(catalog.renderDocument(tableDoc('sales'), documentContext())));
            render(fragment(catalog.renderDocument(rowsDoc, documentContext())));

            await waitFor(() => expect(screen.getByText('ready:A of 1')).toBeTruthy());
            expect(screen.getByText('rows:X,Y')).toBeTruthy();
        });

        it('refuses a data prop that its schema does not type as a string, alone or in a branch', () => {
            const withData = (data: PlainObject) => () =>
                createCatalog({
                    components: [{...TABLE, props: {type: 'object', properties: {data}}}]
                });

            expect(withData({type: 'string'})).not.toThrow();
            expect(withData({oneOf: [{type: 'string'}, {type: 'array'}]})).not.toThrow();
            // A branch with no type takes the type of the schema.
            expect(withData({type: 'string', oneOf: [{pattern: '^a'}]})).not.toThrow();
            [
                {type: 'array'},
                {type: ['string', 'null']},
                {anyOf: [{type: 'number'}, {type: 'array'}]}
            ].forEach(it =>
                expect(withData(it)).toThrow("declares data prop 'data', which its props schema")
            );
        });
    });
});

/** An extension reads a reply's documents, and the chat's call budget, through the catalog. */
describe('ChatUiCatalog documents of a reply', () => {
    it("lists a reply's documents in order: document tool calls, component calls and text UI", () => {
        const catalog = createCatalog(),
            notDocument = {root: 'x', widgets: {}},
            message = {
                id: 'm1',
                role: 'assistant',
                parts: [
                    {type: 'toolCall', id: 'p1', toolName: 'show_ui', input: NESTED},
                    {type: 'toolCall', id: 'p2', toolName: 'show_ui', input: notDocument},
                    {type: 'toolCall', id: 'p3', toolName: 'show_note', input: {text: 'x'}},
                    {type: 'toolCall', id: 'p4', toolName: 'lookup', input: {}},
                    {type: 'text', id: 'p5', text: 'See <ui-note text="y" /> here.'}
                ]
            } as unknown as ChatMessage;
        expect(catalog.documentsOf(message)).toEqual([
            {kind: 'documentTool', partId: 'p1', document: NESTED},
            {kind: 'documentTool', partId: 'p2', input: notDocument},
            {kind: 'component', partId: 'p3', document: toChatUiDocument('note', {text: 'x'})},
            {kind: 'text', partId: 'p5', document: toChatUiDocument('note', {text: 'y'})}
        ]);
    });

    it("gives one call budget per chat, whichever catalog asks, as the chat's programs share it", () => {
        const chat = {} as ChatModel,
            budget = createCatalog().callBudgetOf(chat);
        expect(createCatalog().callBudgetOf(chat)).toBe(budget);
        expect(createCatalog().callBudgetOf({} as ChatModel)).not.toBe(budget);
    });
});

/** An answer renderer lays a catalog's documents out its own way, with the catalog's parts. */
describe('ChatUiCatalog answer renderer', () => {
    it("supplies the document tool, given the catalog and the catalog's own tool", () => {
        const documentTool = vi.fn((_, tool) => ({...tool, description: 'Mine.'})),
            catalog = createCatalog({answers: {documentTool, renderDocument: () => null}});

        expect(catalog.documentTool).toMatchObject({name: 'show_ui', description: 'Mine.'});
        expect(documentTool).toHaveBeenCalledWith(
            catalog,
            expect.objectContaining({name: 'show_ui', display: 'inline'})
        );
    });

    it('changes the version when it changes the document tool, so that a server export can match', () => {
        const base = createCatalog().version,
            passThrough = createCatalog({
                answers: {documentTool: (_, tool) => tool, renderDocument: () => null}
            }),
            own = createCatalog({
                answers: {
                    documentTool: (_, tool) => ({
                        ...tool,
                        parameters: {type: 'object', properties: {layout: {type: 'string'}}}
                    }),
                    renderDocument: () => null
                }
            });

        expect(passThrough.version).toBe(base);
        expect(own.version).not.toBe(base);
    });

    it('renders each document that passes the structure checks, repaired, in place of the catalog', () => {
        silenceWarnings();
        const renderDocument = vi.fn(() => 'mine'),
            catalog = createCatalog({answers: {documentTool: (_, tool) => tool, renderDocument}}),
            context = documentContext(),
            unrepaired = {root: 'top', elements: {top: {component: 'note', props: {text: 'a'}}}},
            broken = doc({top: stack(['top'])});

        expect(markup(catalog.renderDocument(unrepaired, context))).toBe('mine');
        expect(renderDocument).toHaveBeenCalledWith(
            catalog,
            catalog.repairDocument(unrepaired),
            context
        );

        expect(markup(catalog.renderDocument(broken, context))).toContain(
            'This content could not be displayed.'
        );
        expect(renderDocument).toHaveBeenCalledTimes(1);
    });

    it('draws each element with the component, placeholder and fallback of the catalog', () => {
        silenceWarnings();
        const catalog = createCatalog({answers: REVERSED}),
            partial = doc({top: stack(['a', 'late']), a: noteEl('a')}),
            complete = doc({
                top: stack(['a', 'bad', 'gone']),
                a: noteEl('a'),
                bad: {component: 'note', props: {text: 1}}
            });

        expect(markup(catalog.renderDocument(NESTED, documentContext()))).toBe('[(b)(a)]');
        expect(markup(catalog.renderDocument(partial, documentContext({isPartial: true})))).toMatch(
            /^\[<div[^>]*>Building…<\/div>\(a\)\]$/
        );

        const html = markup(catalog.renderDocument(complete, documentContext()));
        expect(html).toContain('(a)');
        expect(html).toContain('This note could not be displayed.');
        expect(html).toContain('elements.bad.props.text: expected string, got number');
        expect(html).toContain('elements.gone: missing');
    });

    it('puts its caption items on every tool the catalog makes, given the call', () => {
        const captionItems = vi.fn(() => ['Add']),
            catalog = createCatalog({answers: {...REVERSED, captionItems}}),
            part = callPart('output-available', {text: 'a'}),
            context = renderContext(),
            tools = [...catalog.tools, catalog.documentTool, ...catalog.displayTools];

        expect(catalog.tools).not.toHaveLength(0);
        tools.forEach(tool => expect(tool.captionItems(part, context)).toEqual(['Add']));
        expect(captionItems).toHaveBeenCalledWith(catalog, {part}, context);
    });

    it("keeps its document tool's own caption items", () => {
        const own = () => ['Own'],
            catalog = createCatalog({
                answers: {
                    ...REVERSED,
                    documentTool: (_, tool) => ({...tool, captionItems: own}),
                    captionItems: () => ['Add']
                }
            });

        expect(catalog.documentTool.captionItems).toBe(own);
    });

    it('contains a component that throws in a fallback', () => {
        silenceWarnings();
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        onTestFinished(() => error.mockRestore());

        const boom: ChatUiComponentSpec = {
                name: 'boom',
                description: 'Throws.',
                props: {type: 'object'},
                render: () => {
                    throw new Error('Kaboom');
                }
            },
            catalog = createCatalog({components: [STACK, NOTE, boom], answers: REVERSED}),
            {container} = render(
                fragment(
                    catalog.renderDocument(
                        doc({
                            top: stack(['b', 'n']),
                            b: {component: 'boom', props: {}},
                            n: noteEl('alive')
                        }),
                        documentContext()
                    )
                )
            );

        expect(container.textContent).toContain('(alive)');
        expect(container.textContent).toContain('This boom could not be displayed.');
    });
});

//------------------
// Helpers
//------------------
// Lays each container's children out last to first, and leaves its slots out.
const REVERSED: ChatUiAnswerRenderer = {
    documentTool: (_, tool) => tool,
    renderDocument: (catalog, document, context) => {
        const draw = (id: string): ReactNode => {
            const element = document.elements[id];
            if (!element && context.isPartial) return catalog.renderPlaceholder(null, id);
            if (!element || !isEmpty(catalog.elementProblems(id, element))) {
                return catalog.renderElementFallback(id, {element}, context, id);
            }
            return catalog.renderComponent(
                catalog.getComponent(element.component),
                {id, ...element},
                context,
                {children: [...(element.children ?? [])].reverse().map(draw), slots: {}}
            );
        };
        return draw(document.root);
    }
};

const STACK: ChatUiComponentSpec = {
        name: 'stack',
        description: 'A vertical stack.',
        props: {type: 'object', additionalProperties: false, properties: {}},
        slots: ['default', 'header'],
        render: (_, {children, slots}) =>
            fragment({children: ['[', ...(slots.header ?? []), ...children, ']']})
    },
    NOTE: ChatUiComponentSpec<{text: string}> = {
        name: 'note',
        description: 'A short note.\nMore detail.',
        props: {type: 'object', properties: {text: {type: 'string'}}},
        validate: ({text}) => (text === 'bad' ? ['text: must not be "bad"'] : []),
        render: ({text}) => `(${text})`
    },
    NEEDY: ChatUiComponentSpec = {
        name: 'needy',
        description: 'Needs a title.',
        props: {type: 'object', properties: {title: {type: 'string'}}, required: ['title']},
        render: () => 'needy'
    },
    LIST: ChatUiComponentSpec = {
        name: 'list',
        description: 'A list.',
        props: {type: 'object', properties: {items: {type: 'array', items: {type: 'string'}}}},
        render: () => null
    },
    // Shows whether its data is loading.
    LOADING: ChatUiComponentSpec = {
        name: 'loading',
        description: 'Shows its loading state.',
        props: {type: 'object', properties: {}},
        render: (_, {isLoading}) => `(loading=${isLoading})`
    },
    COLUMNS = [{name: 'r', type: 'string' as const}];

const NESTED: ChatUiDocument = {
    root: 'top',
    elements: {
        top: {...stack(['a', 'b']), slots: {header: ['h']}},
        h: {component: 'note', props: {text: 'Head'}},
        a: {component: 'note', props: {text: 'a'}},
        b: {component: 'note', props: {text: 'b'}}
    }
};

function createCatalog(config: Partial<ChatUiCatalogConfig> = {}): ChatUiCatalog {
    return new ChatUiCatalog({components: [STACK, NOTE, LIST], ...config});
}

function doc(elements: Record<string, PlainObject>, root: string = 'top'): ChatUiDocument {
    return {root, elements: elements as any};
}

function stack(children: string[]): PlainObject & {component: string; props: PlainObject} {
    return {component: 'stack', props: {}, children};
}

function noteEl(text: string) {
    return {component: 'note', props: {text}};
}

function tableDoc(data: string): ChatUiDocument {
    return doc({t: {component: 'table', props: {data}}}, 't');
}

function renameNotes(d: ChatUiDocument, from: string, to: string) {
    const top = d.elements.top;
    return {
        ...d.elements,
        top: {...top, props: {text: top.props.text === from ? to : top.props.text}}
    };
}

function describeLoad(load: ChatDataLoadModel): string {
    const {state, frame} = load;
    return state === 'ready'
        ? `ready:${frame.rows.map(it => it.r).join(',')} of ${frame.totalRows}`
        : state;
}

function renderContext(): ChatPartRenderContext {
    return {chatModel: null, messageId: 'm1'};
}

function documentContext(opts: {isPartial?: boolean} = {}): ChatUiDocumentContext {
    return {
        ...renderContext(),
        part: {type: 'data', id: 'd1', dataType: 'xh.chat.ui', data: null},
        isPartial: !!opts.isPartial
    };
}

function callPart(state: ChatToolCallPart['state'], input: PlainObject): ChatToolCallPart {
    return {
        type: 'toolCall',
        id: 'c1',
        toolName: 'show_ui',
        state,
        inputText: JSON.stringify(input),
        input,
        output: null,
        errorText: null
    };
}

function silenceWarnings() {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    return warn;
}

function markup(content: ReactNode): string {
    return renderToStaticMarkup(fragment({children: content}))
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
}
