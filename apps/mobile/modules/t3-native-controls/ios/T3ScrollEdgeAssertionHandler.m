#import <Foundation/Foundation.h>
#import <os/log.h>

/// iOS 27.2's scroll-edge effect asserts in `_UIIntervalFromCGRect` when a bar's pocket rect converts
/// to CGRectNull, aborting the app mid-swipe; 27.0 skipped such a bar at the same spot. This main-thread
/// handler lets that one assertion return, so UIKit gets a non-intersecting interval and skips the bar
/// again. Every other assertion raises as before.
@interface T3ScrollEdgeAssertionHandler : NSAssertionHandler
@end

@implementation T3ScrollEdgeAssertionHandler

+ (void)load
{
  NSThread.mainThread.threadDictionary[NSAssertionHandlerKey] = [self new];
}

- (void)handleFailureInFunction:(NSString *)functionName
                           file:(NSString *)fileName
                     lineNumber:(NSInteger)line
                    description:(NSString *)format, ...
{
  va_list args;
  va_start(args, format);
  NSString *description = format ? [[NSString alloc] initWithFormat:format arguments:args] : @"";
  va_end(args);
  if ([functionName containsString:@"_UIIntervalFromCGRect"] && [description hasPrefix:@"Unable to convert CGRectNull"]) {
    os_log_error(OS_LOG_DEFAULT, "Skipped UIKit scroll-edge assertion: %{public}@", description);
    return;
  }
  [super handleFailureInFunction:functionName file:fileName lineNumber:line description:@"%@", description];
}

@end
