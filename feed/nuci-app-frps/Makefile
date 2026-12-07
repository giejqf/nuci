# SPDX-License-Identifier: Apache-2.0
#
# NuCI app: frp server (apps/nuci-app-frps).

include $(TOPDIR)/rules.mk

NUCI_APP_ID:=frps
NUCI_APP_TITLE:=NuCI app: frp server
NUCI_APP_DEPENDS:=+frps
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
