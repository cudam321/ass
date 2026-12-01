//! Accessibility tree outline and DOM field classification.
//!
//! Builds a screen-reader-style outline from DevTools `Accessibility.getFullAXTree`
//! and classifies interactive form controls from `DOM.describeNode` tag/attributes
//! so passwords, sign-in codes, payment fields, file uploads, system pickers, and
//! embedded frames are protected from unintended agent access.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

use super::protocol;

const NAME_CHARS: usize = 200;
const TEXT_CHARS: usize = 1_000;
const URL_CHARS: usize = 300;
pub const MAX_OUTLINE_CHARS: usize = 400_000;
pub const MAX_FIELDS: usize = 200;
const CUT: &str = "- (cut: the page holds more than a snapshot shows)";

const FIELD_ROLES: [&str; 6] = [
    "textbox",
    "searchbox",
    "combobox",
    "listbox",
    "spinbutton",
    "slider",
];

const TEXT_ROLES: [&str; 4] = ["textbox", "searchbox", "combobox", "spinbutton"];

const PLAIN_ROLES: [&str; 6] = [
    "generic",
    "none",
    "presentation",
    "paragraph",
    "LabelText",
    "Section",
];

const SKIPPED_ROLES: [&str; 3] = ["InlineTextBox", "LineBreak", "ListMarker"];

const FRAME_ROLES: [&str; 5] = [
    "Iframe",
    "IframePresentational",
    "PluginObject",
    "EmbeddedObject",
    "FencedFrame",
];

const PICKER_ROLES: [&str; 5] = ["ColorWell", "Date", "DateTime", "InputTime", "PopUpButton"];

/// Returns `true` if `role` represents an embedded frame or plugin/object container.
pub fn is_frame_role(role: &str) -> bool {
    FRAME_ROLES.iter().any(|r| r.eq_ignore_ascii_case(role))
}

/// Returns `true` if `role` represents a native system picker or menu control.
pub fn is_picker_role(role: &str) -> bool {
    PICKER_ROLES.iter().any(|r| r.eq_ignore_ascii_case(role))
}

/// Returns `true` if `node` must be classified via DOM tag/attributes before interaction.
///
/// Covers all standard form fields (`FIELD_ROLES`), any editable node (`takes_text`),
/// buttons (since `<input type="file">` has AX role `"button"`), and native pickers.
pub fn needs_classification(node: &Node) -> bool {
    let role = node.role.as_str();
    FIELD_ROLES.contains(&role) || takes_text(node) || role == "button" || is_picker_role(role)
}

const PAYMENT_TOKENS: [&str; 12] = [
    "cc-name",
    "cc-given-name",
    "cc-additional-name",
    "cc-family-name",
    "cc-number",
    "cc-exp",
    "cc-exp-month",
    "cc-exp-year",
    "cc-csc",
    "cc-type",
    "transaction-currency",
    "transaction-amount",
];

const CREDENTIAL_TOKENS: [&str; 3] = ["current-password", "new-password", "one-time-code"];

/// Classification of a DOM form control from its own tag and attributes.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Field {
    #[default]
    Plain,
    Password,
    Payment,
    File,
    Picker,
    Frame,
    /// Control required DOM classification but was omitted from the `kinds` map (fail closed).
    Unclassified,
}

const FRAME_TAGS: [&str; 5] = ["IFRAME", "FRAME", "OBJECT", "EMBED", "FENCEDFRAME"];
const PICKER_TYPES: [&str; 6] = ["color", "date", "datetime-local", "month", "week", "time"];

/// Classifies a DOM node by its tag name (`node_name`) and flat `[name, value, ...]` attributes.
pub fn field(node_name: &str, attributes: &[String]) -> Field {
    let attribute = |wanted: &str| {
        attributes
            .chunks(2)
            .find(|pair| pair[0].eq_ignore_ascii_case(wanted))
            .and_then(|pair| pair.get(1))
            .map(String::as_str)
    };
    let tokens: Vec<String> = attribute("autocomplete")
        .unwrap_or("")
        .split_ascii_whitespace()
        .map(str::to_ascii_lowercase)
        .collect();
    let has = |set: &[&str]| tokens.iter().any(|token| set.contains(&token.as_str()));
    let input = node_name.eq_ignore_ascii_case("input");
    let kind = attribute("type").map(|kind| kind.trim().to_ascii_lowercase());
    let menu = node_name.eq_ignore_ascii_case("select")
        && attribute("multiple").is_none()
        && attribute("size")
            .and_then(|size| size.trim().parse::<u32>().ok())
            .is_none_or(|size| size <= 1);
    if input && kind.as_deref() == Some("file") {
        Field::File
    } else if (input && kind.as_deref() == Some("password")) || has(&CREDENTIAL_TOKENS) {
        Field::Password
    } else if has(&PAYMENT_TOKENS) {
        Field::Payment
    } else if menu
        || (input
            && kind
                .as_deref()
                .is_some_and(|kind| PICKER_TYPES.contains(&kind)))
    {
        Field::Picker
    } else {
        Field::Plain
    }
}

/// Returns the fixed MCP refusal reason if `tab_type` must reject `field`, or `None`.
pub fn typing_refusal(field: Field) -> Option<&'static str> {
    match field {
        Field::Plain => None,
        Field::Password => Some(protocol::PASSWORD),
        Field::Payment => Some(protocol::PAYMENT),
        Field::File => Some(protocol::FILE_INPUT),
        Field::Picker => Some(protocol::PICKER),
        Field::Frame => Some(protocol::FRAME),
        Field::Unclassified => Some(protocol::UNCLASSIFIED),
    }
}

/// Returns the fixed MCP refusal reason if `tab_click` must reject `field`, or `None`.
pub fn click_refusal(field: Field) -> Option<&'static str> {
    match field {
        Field::File => Some(protocol::FILE_INPUT),
        Field::Picker => Some(protocol::PICKER),
        Field::Frame => Some(protocol::FRAME),
        Field::Unclassified => Some(protocol::UNCLASSIFIED),
        Field::Plain | Field::Password | Field::Payment => None,
    }
}

/// Classifies what a click on `node_name` with `attributes` would open.
pub fn click_field(node_name: &str, attributes: &[String]) -> Field {
    if FRAME_TAGS
        .iter()
        .any(|tag| node_name.eq_ignore_ascii_case(tag))
    {
        return Field::Frame;
    }
    let kept: Vec<String> = attributes
        .chunks(2)
        .filter(|pair| !pair[0].eq_ignore_ascii_case("autocomplete"))
        .flatten()
        .cloned()
        .collect();
    match field(node_name, &kept) {
        Field::File => Field::File,
        Field::Picker => Field::Picker,
        Field::Plain | Field::Password | Field::Payment | Field::Frame | Field::Unclassified => {
            Field::Plain
        }
    }
}

fn tag_and_attributes(node: &Value) -> (&str, Vec<String>) {
    let name = node["nodeName"].as_str().unwrap_or("");
    let attributes = node["attributes"]
        .as_array()
        .map(|list| {
            list.iter()
                .map(|a| a.as_str().unwrap_or("").to_owned())
                .collect()
        })
        .unwrap_or_default();
    (name, attributes)
}

pub fn clicked(node: &Value) -> Field {
    let (name, attributes) = tag_and_attributes(node);
    click_field(name, &attributes)
}

pub fn label_control(answer: &Value) -> Field {
    let Some([name, attributes]) = answer.as_array().map(Vec::as_slice) else {
        return Field::Plain;
    };
    let node = serde_json::json!({ "nodeName": name, "attributes": attributes });
    clicked(&node)
}

pub fn described(node: &Value) -> Field {
    let (name, attributes) = tag_and_attributes(node);
    field(name, &attributes)
}

pub fn subtree(node: &Value) -> HashMap<i32, Field> {
    let mut found = HashMap::new();
    let mut stack = vec![node];
    while let Some(node) = stack.pop() {
        if let Some(id) = node["backendNodeId"]
            .as_i64()
            .and_then(|id| i32::try_from(id).ok())
        {
            found.insert(id, clicked(node));
        }
        for key in ["children", "shadowRoots", "pseudoElements"] {
            if let Some(list) = node[key].as_array() {
                stack.extend(list.iter());
            }
        }
        if node["templateContent"].is_object() {
            stack.push(&node["templateContent"]);
        }
    }
    found
}

/// Computes the click target coordinates inside the viewport from `DOM.getContentQuads`.
pub fn point(quads: &Value, width: f64, height: f64) -> Option<(f64, f64)> {
    for quad in quads.as_array()? {
        let numbers: Vec<f64> = quad.as_array()?.iter().filter_map(Value::as_f64).collect();
        if numbers.len() != 8 || numbers.iter().any(|n| !n.is_finite()) {
            continue;
        }
        let xs = [numbers[0], numbers[2], numbers[4], numbers[6]];
        let ys = [numbers[1], numbers[3], numbers[5], numbers[7]];
        let left = xs.iter().copied().fold(f64::INFINITY, f64::min).max(0.0);
        let right = xs
            .iter()
            .copied()
            .fold(f64::NEG_INFINITY, f64::max)
            .min(width);
        let top = ys.iter().copied().fold(f64::INFINITY, f64::min).max(0.0);
        let bottom = ys
            .iter()
            .copied()
            .fold(f64::NEG_INFINITY, f64::max)
            .min(height);
        if right - left >= 1.0 && bottom - top >= 1.0 {
            return Some(((left + right) / 2.0, (top + bottom) / 2.0));
        }
    }
    None
}

/// One node of a DevTools accessibility tree.
#[derive(Debug, Default)]
pub struct Node {
    ignored: bool,
    role: String,
    name: String,
    value: String,
    properties: Vec<(String, Value)>,
    children: Vec<String>,
    backend: Option<i32>,
}

impl Node {
    pub fn role(&self) -> &str {
        &self.role
    }

    pub fn name(&self) -> &str {
        &self.name
    }

    pub fn backend(&self) -> Option<i32> {
        self.backend
    }

    pub fn same(&self, element: &Element) -> bool {
        self.role == element.role && cut(&self.name, NAME_CHARS) == element.name
    }

    fn property(&self, name: &str) -> Option<&Value> {
        self.properties
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value)
    }

    fn flag(&self, name: &str) -> bool {
        matches!(self.property(name), Some(Value::Bool(true)))
            || self.property(name).and_then(Value::as_str) == Some("true")
    }
}

/// Parsed accessibility tree from `Accessibility.getFullAXTree` or `getPartialAXTree`.
#[derive(Debug, Default)]
pub struct Tree {
    nodes: HashMap<String, Node>,
    root: Option<String>,
    order: Vec<String>,
}

impl Tree {
    pub fn parse(answer: &Value) -> Tree {
        let mut tree = Tree::default();
        for node in answer["nodes"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
            let Some(id) = node["nodeId"].as_str() else {
                continue;
            };
            let text = |key: &str| cut(node[key]["value"].as_str().unwrap_or(""), TEXT_CHARS);
            let properties = node["properties"]
                .as_array()
                .map(|list| {
                    list.iter()
                        .filter_map(|p| {
                            Some((p["name"].as_str()?.to_owned(), p["value"]["value"].clone()))
                        })
                        .collect()
                })
                .unwrap_or_default();
            let children = node["childIds"]
                .as_array()
                .map(|list| {
                    list.iter()
                        .filter_map(|c| c.as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default();
            let parsed = Node {
                ignored: node["ignored"].as_bool().unwrap_or(false),
                role: text("role"),
                name: text("name"),
                value: text("value"),
                properties,
                children,
                backend: node["backendDOMNodeId"]
                    .as_i64()
                    .and_then(|id| i32::try_from(id).ok()),
            };
            if tree.root.is_none() {
                tree.root = Some(id.to_owned());
            }
            tree.order.push(id.to_owned());
            tree.nodes.insert(id.to_owned(), parsed);
        }
        tree
    }

    pub fn of(&self, backend: i32) -> Option<&Node> {
        self.order
            .iter()
            .filter_map(|id| self.nodes.get(id))
            .find(|node| node.backend == Some(backend))
    }

    /// Returns every non-ignored backend node ID that requires DOM security classification
    /// (form fields, editable nodes, buttons/file inputs, and pickers) without truncation.
    pub fn fields(&self) -> Vec<i32> {
        let mut seen = HashSet::new();
        self.order
            .iter()
            .filter_map(|id| self.nodes.get(id))
            .filter(|node| !node.ignored && needs_classification(node))
            .filter_map(|node| node.backend)
            .filter(|backend| seen.insert(*backend))
            .collect()
    }
}

pub fn takes_text(node: &Node) -> bool {
    TEXT_ROLES.contains(&node.role.as_str())
        || matches!(
            node.property("editable").and_then(Value::as_str),
            Some("plaintext" | "richtext")
        )
}

pub fn disabled(node: &Node) -> bool {
    node.flag("disabled")
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Element {
    pub role: String,
    pub name: String,
}

#[derive(Debug, Default)]
pub struct Outline {
    pub text: String,
    pub refs: HashMap<i32, Element>,
}

/// Renders an accessibility `Tree` into a textual outline and ref map, redacting sensitive fields.
pub fn outline(tree: &Tree, kinds: &HashMap<i32, Field>) -> Outline {
    let mut out = Outline::default();
    let mut length = 0;
    let Some(root) = &tree.root else {
        return out;
    };
    let mut stack: Vec<(&str, usize, String)> = vec![(root.as_str(), 0, String::new())];
    let mut seen = HashSet::new();
    while let Some((id, depth, above)) = stack.pop() {
        if !seen.insert(id) {
            continue;
        }
        let Some(node) = tree.nodes.get(id) else {
            continue;
        };
        let role = node.role.as_str();
        if SKIPPED_ROLES.contains(&role) {
            continue;
        }
        let plain = node.ignored
            || role == "RootWebArea"
            || (PLAIN_ROLES.contains(&role)
                && node.name.is_empty()
                && !node.flag("focusable")
                && !takes_text(node));
        let mut enter = true;
        let mut line = None;
        let mut named = None;
        if role == "StaticText" {
            let text = node.name.trim();
            if !text.is_empty() && !above.contains(text) {
                line = Some(format!("- text {}", quoted(text, NAME_CHARS)));
            }
            enter = false;
        } else if !plain {
            let (shown, open) = element_line(node, kinds);
            line = Some(shown);
            enter = open;
            if let Some(backend) = node.backend
                && !is_frame_role(role)
            {
                named = Some(backend);
            }
        }
        let (child_depth, child_above) = match &line {
            Some(_) if role != "StaticText" => (depth + 1, node.name.clone()),
            _ => (depth, above),
        };
        if let Some(line) = line {
            let indent = "  ".repeat(depth);
            let added = indent.len() + line.chars().count() + 1;
            if length + added + CUT.len() + 1 > MAX_OUTLINE_CHARS {
                out.text.push_str(CUT);
                out.text.push('\n');
                return out;
            }
            out.text.push_str(&indent);
            out.text.push_str(&line);
            out.text.push('\n');
            length += added;
            if let Some(backend) = named {
                out.refs.insert(
                    backend,
                    Element {
                        role: role.to_owned(),
                        name: cut(&node.name, NAME_CHARS),
                    },
                );
            }
        }
        if enter {
            for child in node.children.iter().rev() {
                stack.push((child.as_str(), child_depth, child_above.clone()));
            }
        }
    }
    out
}

fn element_line(node: &Node, kinds: &HashMap<i32, Field>) -> (String, bool) {
    let role = node.role.as_str();
    let mut line = format!("- {role}");
    if !node.name.is_empty() {
        line.push(' ');
        line.push_str(&quoted(&node.name, NAME_CHARS));
    }
    if is_frame_role(role) {
        return (line, false);
    }
    if let Some(backend) = node.backend {
        line.push_str(&format!(" [ref={backend}]"));
    }
    if node.flag("disabled") {
        line.push_str(" [disabled]");
    }
    if let Some(checked) = node.property("checked") {
        line.push_str(
            match checked
                .as_str()
                .map(str::to_owned)
                .or_else(|| checked.as_bool().map(|on| on.to_string()))
            {
                Some(ref s) if s == "true" => " [checked]",
                Some(ref s) if s == "mixed" => " [mixed]",
                _ => " [unchecked]",
            },
        );
    }
    if node.flag("selected") {
        line.push_str(" [selected]");
    }
    match node.property("expanded") {
        Some(Value::Bool(true)) => line.push_str(" [expanded]"),
        Some(Value::Bool(false)) => line.push_str(" [collapsed]"),
        _ => {}
    }
    if node.flag("pressed") {
        line.push_str(" [pressed]");
    }
    if let Some(level) = node.property("level").and_then(Value::as_i64) {
        line.push_str(&format!(" [level={level}]"));
    }
    if node.flag("required") {
        line.push_str(" [required]");
    }
    if node.flag("focused") {
        line.push_str(" [focused]");
    }
    if FIELD_ROLES.contains(&role) || takes_text(node) {
        let kind = node.backend.and_then(|backend| kinds.get(&backend));
        match kind {
            Some(Field::Plain) => {
                if !node.value.is_empty() {
                    line.push_str(&format!(" value={}", quoted(&node.value, NAME_CHARS)));
                }
                if takes_text(node) {
                    return (line, false);
                }
            }
            Some(Field::Password | Field::Payment) => {
                line.push_str(" [the person fills this]");
                return (line, false);
            }
            Some(Field::Picker) => {
                if !node.value.is_empty() {
                    line.push_str(&format!(" value={}", quoted(&node.value, NAME_CHARS)));
                }
                return (line, false);
            }
            Some(Field::File | Field::Frame | Field::Unclassified) | None => {
                return (line, false);
            }
        }
    } else if is_picker_role(role) {
        if !node.value.is_empty() {
            line.push_str(&format!(" value={}", quoted(&node.value, NAME_CHARS)));
        }
        return (line, false);
    }
    if role == "link"
        && let Some(url) = node.property("url").and_then(Value::as_str)
        && !url.is_empty()
    {
        line.push_str(&format!(" url={}", quoted(url, URL_CHARS)));
    }
    (line, true)
}

fn quoted(text: &str, most: usize) -> String {
    serde_json::to_string(&cut(text, most)).unwrap_or_default()
}

fn cut(text: &str, most: usize) -> String {
    text.chars().take(most).collect()
}

/// Returns `(slice, total_chars, next_start)` for character-based pagination.
pub fn piece(text: &str, start: usize, max: usize) -> (String, usize, usize) {
    let total = text.chars().count();
    let taken: String = text.chars().skip(start).take(max).collect();
    let next = start.min(total) + taken.chars().count();
    (taken, total, next)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn strings(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| (*s).to_owned()).collect()
    }

    #[test]
    fn field_classification_protects_passwords_payments_files_pickers_and_frames() {
        assert_eq!(
            field("INPUT", &strings(&["type", "password"])),
            Field::Password
        );
        assert_eq!(
            field("INPUT", &strings(&["autocomplete", "one-time-code"])),
            Field::Password
        );
        assert_eq!(
            field("INPUT", &strings(&["autocomplete", "cc-number"])),
            Field::Payment
        );
        assert_eq!(field("INPUT", &strings(&["type", "file"])), Field::File);
        assert_eq!(field("SELECT", &strings(&[])), Field::Picker);
        assert_eq!(field("INPUT", &strings(&["type", "text"])), Field::Plain);
        assert_eq!(click_field("IFRAME", &strings(&[])), Field::Frame);

        assert_eq!(typing_refusal(Field::Plain), None);
        assert_eq!(typing_refusal(Field::Password), Some(protocol::PASSWORD));
        assert_eq!(typing_refusal(Field::Payment), Some(protocol::PAYMENT));
        assert_eq!(typing_refusal(Field::File), Some(protocol::FILE_INPUT));
        assert_eq!(typing_refusal(Field::Picker), Some(protocol::PICKER));
        assert_eq!(typing_refusal(Field::Frame), Some(protocol::FRAME));
        assert_eq!(click_refusal(Field::File), Some(protocol::FILE_INPUT));
        assert_eq!(click_refusal(Field::Picker), Some(protocol::PICKER));
        assert_eq!(click_refusal(Field::Frame), Some(protocol::FRAME));
        assert_eq!(click_refusal(Field::Password), None);
    }

    #[test]
    fn outline_redacts_secret_values_and_keeps_refs() {
        let ax = json!({
            "nodes": [
                { "nodeId": "1", "role": { "value": "RootWebArea" }, "childIds": ["2", "3", "4"] },
                { "nodeId": "2", "role": { "value": "textbox" }, "name": { "value": "Email" }, "value": { "value": "a@b.c" }, "backendDOMNodeId": 10 },
                { "nodeId": "3", "role": { "value": "textbox" }, "name": { "value": "Password" }, "value": { "value": "hunter2" }, "backendDOMNodeId": 11 },
                { "nodeId": "4", "role": { "value": "button" }, "name": { "value": "Sign in" }, "backendDOMNodeId": 12 }
            ]
        });
        let tree = Tree::parse(&ax);
        let mut kinds = HashMap::new();
        kinds.insert(10, Field::Plain);
        kinds.insert(11, Field::Password);
        let out = outline(&tree, &kinds);
        assert!(
            out.text
                .contains("- textbox \"Email\" [ref=10] value=\"a@b.c\"")
        );
        assert!(
            out.text
                .contains("- textbox \"Password\" [ref=11] [the person fills this]")
        );
        assert!(!out.text.contains("hunter2"));
        assert!(out.text.contains("- button \"Sign in\" [ref=12]"));
        assert_eq!(out.refs.len(), 3);
    }

    #[test]
    fn piece_paginates_on_char_boundaries() {
        let (s, total, next) = piece("αβγδε", 1, 2);
        assert_eq!(s, "βγ");
        assert_eq!(total, 5);
        assert_eq!(next, 3);
    }
}
