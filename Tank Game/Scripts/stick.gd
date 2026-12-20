extends Control

var value := Vector2.ZERO
var touch_id := -1
var radius := 72.0

func _ready() -> void:
    mouse_filter = Control.MOUSE_FILTER_IGNORE
    queue_redraw()

func _input(event: InputEvent) -> void:
    if not visible:
        return
    if event is InputEventScreenTouch:
        if event.pressed and touch_id == -1 and get_global_rect().has_point(event.position):
            touch_id = event.index
            _update_value(event.position)
        elif not event.pressed and event.index == touch_id:
            touch_id = -1
            value = Vector2.ZERO
            queue_redraw()
    elif event is InputEventScreenDrag and event.index == touch_id:
        _update_value(event.position)

func _update_value(screen_position: Vector2) -> void:
    value = ((screen_position - global_position - size * 0.5) / radius).limit_length()
    queue_redraw()

func _draw() -> void:
    var center := size * 0.5
    draw_circle(center, radius, Color(0.08, 0.12, 0.18, 0.48))
    draw_arc(center, radius, 0, TAU, 48, Color(1, 1, 1, 0.55), 3)
    draw_circle(center + value * radius, 28, Color(0.9, 0.95, 1, 0.8))